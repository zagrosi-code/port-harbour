//! Port + process scanning.

use std::collections::hash_map::Entry;
use std::collections::{HashMap, HashSet};
use std::net::{IpAddr, SocketAddr};

use crate::activity::Clients;
use crate::conn::Conn;
use crate::detect::container;
use crate::load::Loads;
use crate::processes::Processes;
use crate::program::Program;
use crate::reach::keep_local;
use crate::services::well_known;
use crate::sockets::Sockets;
use anyhow::Result;
use netstat2::{ProtocolSocketInfo, TcpState};
use sysinfo::Pid;

pub struct Scanner {
    pub processes: Processes,
    sockets: Sockets,
    loads: Loads,
}

impl Scanner {
    pub fn new() -> Self {
        Self {
            processes: Processes::new(),
            sockets: Sockets::default(),
            loads: Loads::default(),
        }
    }

    pub fn scan(&mut self, listening_only: bool) -> Result<Vec<Conn>> {
        let mut sockets = self.sockets.read()?;
        // Processes that share a socket come in any order. The oldest one, which
        // usually has the lowest number, speaks for them.
        for socket in &mut sockets {
            socket.associated_pids.sort_unstable();
        }
        let activity = Clients::from_sockets(&sockets);
        self.processes.refresh(&sockets);
        if listening_only {
            sockets.retain(|si| match &si.protocol_socket_info {
                ProtocolSocketInfo::Tcp(t) => t.state == TcpState::Listen,
                ProtocolSocketInfo::Udp(_) => true,
            });
        }

        let owners: HashSet<_> = sockets
            .iter()
            .filter_map(|si| {
                let pid = Pid::from_u32(*si.associated_pids.first()?);
                match &si.protocol_socket_info {
                    ProtocolSocketInfo::Tcp(t) if t.state == TcpState::Listen => {
                        Some((pid, t.local_port, "TCP"))
                    }
                    ProtocolSocketInfo::Udp(u) => Some((pid, u.local_port, "UDP")),
                    _ => None,
                }
            })
            .collect();
        self.processes.refresh_identities(&owners);
        let mut out: Vec<Conn> = Vec::with_capacity(sockets.len());
        let mut seen = HashMap::new();

        for si in sockets {
            let pid = si.associated_pids.first().copied();

            let ip = si.local_addr();
            let port = si.local_port();
            let (proto, state, remote) = match si.protocol_socket_info {
                ProtocolSocketInfo::Tcp(t) => {
                    let remote = if t.state == TcpState::Listen {
                        "*:*".into()
                    } else {
                        fmt_addr(t.remote_addr, t.remote_port)
                    };
                    ("TCP", t.state.to_string(), remote)
                }
                ProtocolSocketInfo::Udp(_) => ("UDP", "LISTEN".into(), "*:*".into()),
            };
            let local = fmt_addr(ip, port);

            let (process, user) = match pid {
                Some(p) => self.processes.pid_info(p),
                None => ("?".into(), "?".into()),
            };

            let ipv6 = ip.is_ipv6();
            let key = (port, proto, pid, ipv6, local.clone(), remote.clone());
            match seen.entry(key) {
                Entry::Vacant(row) => row.insert(out.len()),
                Entry::Occupied(row) => {
                    out[*row.get()].owners.extend(si.associated_pids);
                    continue;
                }
            };

            let owner = pid
                .map(|n| (Pid::from_u32(n), port, proto))
                .filter(|key| owners.contains(key))
                .and_then(|(pid, _, _)| self.processes.identities.get(&pid));
            let tcp_listener = proto == "TCP" && state == "LISTEN";
            let clients = if tcp_listener {
                activity.get(SocketAddr::new(ip, port), &si.associated_pids)
            } else {
                None
            };
            let is_shared = si.associated_pids.len() > 1;
            let forward = owner
                .filter(|_| tcp_listener)
                .and_then(|o| o.forwards.at(ip, port, is_shared));
            // Connections on a listener's port have its owner too.
            let listener = owner.filter(|_| state == "LISTEN");
            let opening = if tcp_listener {
                self.processes.opening(ip, port)
            } else {
                None
            };
            let known = pid.and_then(|n| self.processes.identities.get(&Pid::from_u32(n)));
            let container_engine = match known {
                Some(known) => known.container_engine,
                // Of a process that was not looked at, the name says enough.
                None => container::engine(&Program::new(&process, None, &[], None)),
            };
            #[cfg(target_os = "linux")]
            let inode = Some(si.inode).filter(|&inode| pid.is_none() && inode > 0);
            #[cfg(not(target_os = "linux"))]
            let inode = None;
            let mut conn = Conn {
                port,
                proto,
                state,
                pid,
                process,
                user,
                local,
                remote,
                service: well_known(port),
                ipv6,
                clients,
                forward,
                opening,
                // A forward says already what its process does.
                tunnel: known
                    .and_then(|known| known.tunnel.as_ref())
                    .filter(|_| forward.is_none())
                    .map(|tunnel| tunnel.tool),
                keep_local: None,
                // The system reports 0 for what it does not know.
                started_at: listener.map(|o| o.start_time * 1000).filter(|&at| at > 0),
                memory_bytes: listener.map(|o| o.memory).filter(|&size| size > 0),
                load: None,
                container_engine,
                inode,
                identity: owner.map(|o| o.identity.clone()).unwrap_or_default(),
                owners: si.associated_pids,
            };
            conn.keep_local = keep_local(&conn);
            out.push(conn);
        }
        self.weigh(&mut out);
        Ok(out)
    }

    /// Adds the load to each server.
    fn weigh(&mut self, rows: &mut [Conn]) {
        let mut servers: Vec<_> = rows.iter_mut().filter(|row| is_server(row)).collect();
        for server in &mut servers {
            server.owners.sort_unstable();
            server.owners.dedup();
        }
        if cfg!(windows) {
            self.loads.read(&self.processes.sys);
        }
        let owners = servers.iter().map(|server| server.owners.clone());
        self.loads.refresh(owners.collect());
        for server in servers {
            server.load = self.loads.of(&server.owners);
        }
    }
}

/// The first of these starts all services of a Linux system, and the others those of Windows. They
/// hold ports of their own too.
const START_ALL: [&str; 3] = ["systemd", "services.exe", "wininit.exe"];

/// Whether what the process of a row takes is that of one server. A container engine holds the
/// ports of all containers.
fn is_server(row: &Conn) -> bool {
    row.state == "LISTEN"
        && row.container_engine.is_none()
        && !START_ALL.contains(&row.process.as_str())
}

fn fmt_addr(ip: IpAddr, port: u16) -> String {
    let s = match ip {
        IpAddr::V4(v) => {
            if v.is_unspecified() {
                "*".into()
            } else {
                v.to_string()
            }
        }
        IpAddr::V6(v) => {
            if v.is_unspecified() {
                "*".into()
            } else {
                format!("[{v}]")
            }
        }
    };
    format!("{s}:{port}")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::conn::sample::listener;

    #[test]
    fn whoever_holds_the_ports_of_others_is_no_server() {
        let server = |state: &str, process: &str, container_engine| {
            let mut row = listener(3000, None, "", "");
            (row.state, row.process) = (state.into(), process.into());
            row.container_engine = container_engine;
            is_server(&row)
        };
        assert!(server("LISTEN", "node", None));
        assert!(!server("ESTABLISHED", "node", None));
        assert!(!server("LISTEN", "docker-proxy", Some("docker")));
        for starts_all in ["systemd", "services.exe", "wininit.exe"] {
            assert!(!server("LISTEN", starts_all, None), "{starts_all}");
        }
    }
}
