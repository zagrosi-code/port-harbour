//! Port + process scanning.

use std::collections::hash_map::Entry;
use std::collections::{HashMap, HashSet};
use std::ffi::OsString;
use std::net::{IpAddr, SocketAddr};
use std::time::{Duration, Instant};

use crate::activity::Clients;
use crate::detect::{container_engine, detect, engine_needs_arguments, Identity};
use crate::forward::{self, Forward};
use anyhow::Result;
use netstat2::{
    get_sockets_info, AddressFamilyFlags, ProtocolFlags, ProtocolSocketInfo, SocketInfo, TcpState,
};
use serde::Serialize;
use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind, Users};

#[derive(Debug, Clone, Serialize)]
pub struct Conn {
    pub port: u16,
    pub proto: &'static str,
    pub state: String,
    pub pid: Option<u32>,
    pub process: String,
    pub user: String,
    pub local: String,
    pub remote: String,
    pub service: &'static str,
    pub ipv6: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub clients: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub forward: Option<Forward>,
    /// When a listener's process started, in Unix milliseconds.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub started_at: Option<u64>,
    /// The memory a listener's process occupied when `identity` was read.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub memory_bytes: Option<u64>,
    /// The container engine, in lower case, that the process belongs to.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub container_engine: Option<&'static str>,
    #[serde(flatten)]
    pub identity: Identity,
    /// Every process that holds the socket. `pid` is the first of them.
    #[serde(skip)]
    pub owners: Vec<u32>,
}

impl Conn {
    pub fn proto_label(&self) -> String {
        if self.ipv6 {
            format!("{}6", self.proto)
        } else {
            self.proto.to_string()
        }
    }

    /// What the port serves: a forward, a recognised server or, after a `~`, what
    /// usually has this port.
    pub fn service_label(&self) -> Option<String> {
        if let Some(route) = self.forward {
            return Some(match route.target_port {
                Some(port) => format!("{}→{}", route.kind, port),
                None => format!("{} fwd", route.kind),
            });
        }
        match self.identity.framework {
            Some(name) => Some(name.to_string()),
            None if self.service.is_empty() => None,
            None => Some(format!("~{}", self.service)),
        }
    }
}

// Re-read project files periodically so a rename or a changed manifest appears
// in streaming mode without doing filesystem work on every socket tick.
const IDENTITY_TTL: Duration = Duration::from_secs(15);

struct CachedIdentity {
    start_time: u64,
    /// A process that becomes another program keeps its start time, not its name.
    name: OsString,
    checked_at: Instant,
    memory: u64,
    identity: Identity,
    forwards: Vec<forward::Rule>,
    undeclared: Option<Forward>,
    container_engine: Option<&'static str>,
}

pub struct Scanner {
    sys: System,
    users: Users,
    pid_cache: HashMap<u32, (String, String)>,
    identities: HashMap<Pid, CachedIdentity>,
}

impl Default for Scanner {
    fn default() -> Self {
        Self::new()
    }
}

impl Scanner {
    pub fn new() -> Self {
        let sys = System::new();
        let users = Users::new_with_refreshed_list();
        Self {
            sys,
            users,
            pid_cache: HashMap::new(),
            identities: HashMap::new(),
        }
    }

    pub fn observed_process_start(&self, pid: u32, name: &str) -> Option<u64> {
        if pid == 0 {
            return None;
        }
        let process = self.sys.process(Pid::from_u32(pid))?;
        let start = process.start_time();
        (start > 0 && process.name().to_string_lossy() == name).then_some(start)
    }

    /// Reads the processes that hold `sockets`, and on Windows all of them. sysinfo
    /// keeps the first name and user that it saw for a process, even when that
    /// becomes another program, so every scan starts a new table. A Windows process
    /// never becomes another program, and keeping the table there saves opening
    /// every process again.
    fn refresh_processes(&mut self, sockets: &[SocketInfo]) {
        let holders: HashSet<_> = sockets.iter().flat_map(|si| &si.associated_pids).collect();
        let holders: Vec<_> = holders.into_iter().map(|&pid| Pid::from_u32(pid)).collect();
        let processes = if cfg!(windows) {
            ProcessesToUpdate::All
        } else {
            self.sys = System::new();
            ProcessesToUpdate::Some(&holders)
        };
        let kind = ProcessRefreshKind::new().with_user(UpdateKind::OnlyIfNotSet);
        self.sys.refresh_processes_specifics(processes, true, kind);
        self.pid_cache.clear();
    }

    /// The process name and the user name, as of the last scan.
    pub fn pid_info(&mut self, pid: u32) -> (String, String) {
        if let Some(cached) = self.pid_cache.get(&pid) {
            return cached.clone();
        }
        let (name, user) = match self.sys.process(Pid::from(pid as usize)) {
            Some(p) => {
                let name = p.name().to_string_lossy().into_owned();
                let user = p
                    .user_id()
                    .and_then(|uid| self.users.get_user_by_id(uid))
                    .map(|u| u.name().to_string())
                    .unwrap_or_else(|| "?".into());
                (name, user)
            }
            None => ("?".into(), "?".into()),
        };
        self.pid_cache.insert(pid, (name.clone(), user.clone()));
        (name, user)
    }

    /// Looks at the listeners, and at each other process whose name leaves open
    /// whether it belongs to a container engine.
    fn refresh_identities(
        &mut self,
        sockets: &[SocketInfo],
        ports: &HashSet<(Pid, u16, &'static str)>,
    ) {
        let unclear = sockets.iter().filter_map(|si| {
            let pid = Pid::from_u32(*si.associated_pids.first()?);
            let name = self.sys.process(pid)?.name().to_string_lossy();
            engine_needs_arguments(&name).then_some(pid)
        });
        let listeners = ports.iter().map(|&(pid, _, _)| pid);
        let wanted: HashSet<_> = listeners.chain(unclear).collect();
        let now = Instant::now();
        self.identities.retain(|pid, cached| {
            wanted.contains(pid)
                && now.duration_since(cached.checked_at) < IDENTITY_TTL
                && self
                    .sys
                    .process(*pid)
                    .is_some_and(|p| p.start_time() == cached.start_time && p.name() == cached.name)
        });

        let missing: Vec<_> = wanted
            .into_iter()
            .filter(|pid| !self.identities.contains_key(pid))
            .collect();
        if !missing.is_empty() {
            let kind = ProcessRefreshKind::new()
                .with_exe(UpdateKind::Always)
                .with_cmd(UpdateKind::Always)
                .with_cwd(UpdateKind::Always)
                .with_memory();
            self.sys
                .refresh_processes_specifics(ProcessesToUpdate::Some(&missing), true, kind);
            for &pid in &missing {
                if let Some(process) = self.sys.process(pid) {
                    let name = process.name().to_string_lossy();
                    let (exe, cmd) = (process.exe(), process.cmd());
                    self.identities.insert(
                        pid,
                        CachedIdentity {
                            start_time: process.start_time(),
                            name: process.name().to_owned(),
                            checked_at: now,
                            memory: process.memory(),
                            identity: detect(&name, exe, cmd, process.cwd()),
                            forwards: forward::parse(&name, cmd),
                            undeclared: forward::undeclared(&name, cmd),
                            container_engine: container_engine(&name, exe, cmd),
                        },
                    );
                }
            }
            for pid in missing {
                self.name_worker(pid, ports);
            }
        }
    }

    /// A reloading or preloading server hands its socket to processes whose own
    /// command line does not name it.
    fn name_worker(&mut self, pid: Pid, ports: &HashSet<(Pid, u16, &'static str)>) {
        let shares_port = |parent: &Pid| {
            ports.iter().any(|&(owner, port, proto)| {
                owner == pid && ports.contains(&(*parent, port, proto))
            })
        };
        let server = self
            .sys
            .process(pid)
            .and_then(|process| process.parent())
            .filter(shares_port)
            .and_then(|parent| self.identities.get(&parent))
            .map(|parent| parent.identity.clone())
            .filter(|identity| identity.framework.is_some());
        if let (Some(server), Some(worker)) = (server, self.identities.get_mut(&pid)) {
            if worker.identity.framework.is_none() {
                worker.identity = server;
            }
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
        if listening_only {
            sockets.retain(|si| match &si.protocol_socket_info {
                ProtocolSocketInfo::Tcp(t) => t.state == TcpState::Listen,
                ProtocolSocketInfo::Udp(_) => true,
            });
        }
        self.refresh_processes(&sockets);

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
        self.refresh_identities(&sockets, &owners);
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
                Some(p) => self.pid_info(p),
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
                .and_then(|(pid, _, _)| self.identities.get(&pid));
            let tcp_listener = proto == "TCP" && state == "LISTEN";
            let clients = if tcp_listener {
                activity.get(SocketAddr::new(ip, port), &si.associated_pids)
            } else {
                None
            };
            let forward = owner.filter(|_| tcp_listener).and_then(|o| {
                let declared = forward::for_listener(&o.forwards, ip, port);
                declared
                    .filter(|_| si.associated_pids.len() == 1)
                    .or(o.undeclared)
            });
            // Connections on a listener's port have its owner too.
            let listener = owner.filter(|_| state == "LISTEN");
            // Of a process that was not looked at, the name says enough.
            let container_engine = match pid.and_then(|n| self.identities.get(&Pid::from_u32(n))) {
                Some(known) => known.container_engine,
                None => container_engine(&process, None, &[]),
            };
            out.push(Conn {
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
                // The system reports 0 for what it does not know.
                started_at: listener.map(|o| o.start_time * 1000).filter(|&at| at > 0),
                memory_bytes: listener.map(|o| o.memory).filter(|&size| size > 0),
                container_engine,
                identity: owner.map(|o| o.identity.clone()).unwrap_or_default(),
                owners: si.associated_pids,
            });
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

pub fn well_known(port: u16) -> &'static str {
    match port {
        20 => "FTP-data",
        21 => "FTP",
        22 => "SSH",
        23 => "Telnet",
        25 => "SMTP",
        53 => "DNS",
        67 => "DHCP",
        80 => "HTTP",
        110 => "POP3",
        123 => "NTP",
        143 => "IMAP",
        161 => "SNMP",
        389 => "LDAP",
        443 => "HTTPS",
        445 => "SMB",
        465 => "SMTPS",
        587 => "SMTP-sub",
        631 => "IPP",
        636 => "LDAPS",
        993 => "IMAPS",
        995 => "POP3S",
        1433 => "MSSQL",
        1521 => "Oracle",
        2049 => "NFS",
        2375 => "Docker",
        2376 => "Docker-TLS",
        2379 => "etcd",
        3000 => "Node/Dev",
        3306 => "MySQL",
        3389 => "RDP",
        4200 => "Angular",
        4222 => "NATS",
        4369 => "Erlang",
        5000 => "Flask",
        5173 => "Vite",
        5432 => "Postgres",
        5601 => "Kibana",
        5672 => "RabbitMQ",
        6379 => "Redis",
        6443 => "K8s-API",
        6666 => "IRC",
        7777 => "Game",
        8000 => "HTTP-dev",
        8080 => "HTTP-alt",
        8086 => "InfluxDB",
        8443 => "HTTPS-alt",
        8888 => "Jupyter",
        9000 => "PHP-FPM",
        9092 => "Kafka",
        9200 => "ES",
        9300 => "ES-tx",
        11211 => "Memcached",
        15672 => "RMQ-mgmt",
        25565 => "Minecraft",
        27017 => "MongoDB",
        50000 => "DB2",
        _ => "",
    }
}

#[cfg(test)]
pub mod sample {
    use super::{well_known, Conn};
    use crate::detect::Identity;

    pub fn listener(port: u16, root: Option<&str>, project: &str, framework: &'static str) -> Conn {
        Conn {
            port,
            proto: "TCP",
            state: "LISTEN".into(),
            pid: None,
            process: "node".into(),
            user: "?".into(),
            local: format!("127.0.0.1:{port}"),
            remote: "*:*".into(),
            service: well_known(port),
            ipv6: false,
            clients: None,
            forward: None,
            started_at: None,
            memory_bytes: None,
            container_engine: None,
            identity: Identity {
                project_root: root.map(Into::into),
                project: (!project.is_empty()).then(|| project.to_owned()),
                framework: (!framework.is_empty()).then_some(framework),
            },
            owners: Vec::new(),
        }
    }
}
