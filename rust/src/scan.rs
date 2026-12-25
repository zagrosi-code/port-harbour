//! Port + process scanning.

use std::collections::hash_map::Entry;
use std::collections::{HashMap, HashSet};
use std::net::{IpAddr, SocketAddr};

use crate::activity::Clients;
use crate::conn::Conn;
use crate::detect::container;
use crate::processes::Processes;
use crate::program::Program;
use crate::reach::keep_local;
use crate::services::well_known;
use anyhow::Result;
use netstat2::{get_sockets_info, AddressFamilyFlags, ProtocolFlags, ProtocolSocketInfo, TcpState};
use sysinfo::Pid;

pub struct Scanner {
    pub processes: Processes,
}

impl Scanner {
    pub fn new() -> Self {
        Self {
            processes: Processes::new(),
        }
    }

    pub fn scan(&mut self, listening_only: bool) -> Result<Vec<Conn>> {
        let af = AddressFamilyFlags::IPV4 | AddressFamilyFlags::IPV6;
        let proto = ProtocolFlags::TCP | ProtocolFlags::UDP;
        let mut sockets = get_sockets_info(af, proto)?;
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
            let internet = if tcp_listener {
                self.processes.tunnel_to(ip, port)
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
                internet,
                // A forward says already what its process does.
                tunnel: known
                    .and_then(|known| known.tunnel)
                    .filter(|_| forward.is_none())
                    .map(|tunnel| tunnel.tool),
                keep_local: None,
                // The system reports 0 for what it does not know.
                started_at: listener.map(|o| o.start_time * 1000).filter(|&at| at > 0),
                memory_bytes: listener.map(|o| o.memory).filter(|&size| size > 0),
                container_engine,
                inode,
                identity: owner.map(|o| o.identity.clone()).unwrap_or_default(),
                owners: si.associated_pids,
            };
            conn.keep_local = keep_local(&conn);
            out.push(conn);
        }
        Ok(out)
    }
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
