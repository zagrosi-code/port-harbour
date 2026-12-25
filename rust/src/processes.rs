//! The processes that hold the sockets.

use std::collections::{HashMap, HashSet};
use std::ffi::OsString;
use std::net::IpAddr;
use std::time::{Duration, Instant};

use netstat2::SocketInfo;
use sysinfo::{Networks, Pid, ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind, Users};

use crate::detect::{container, detect, Identity};
use crate::forward::{self, Forwards};
use crate::program::Program;
use crate::tunnel::{self, Tunnel};

// Re-read project files periodically so a rename or a changed manifest appears
// in streaming mode without doing filesystem work on every socket tick.
const IDENTITY_TTL: Duration = Duration::from_secs(15);

/// What the scanner keeps of a process that it has looked at.
pub struct CachedIdentity {
    pub start_time: u64,
    /// A process that becomes another program keeps its start time, not its name.
    name: OsString,
    checked_at: Instant,
    pub memory: u64,
    pub identity: Identity,
    pub forwards: Forwards,
    pub tunnel: Option<Tunnel>,
    pub container_engine: Option<&'static str>,
}

/// The processes of the last scan, and what is known of those that it looked at.
pub struct Processes {
    sys: System,
    /// Whoever holds a socket. A process in a container has a network of its own, so its
    /// sockets are not among those of this computer.
    holders: Vec<Pid>,
    users: Users,
    pid_cache: HashMap<u32, (String, String)>,
    pub identities: HashMap<Pid, CachedIdentity>,
}

impl Processes {
    pub fn new() -> Self {
        let sys = System::new();
        let users = Users::new_with_refreshed_list();
        Self {
            sys,
            holders: Vec::new(),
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
    pub fn refresh(&mut self, sockets: &[SocketInfo]) {
        let holders: HashSet<_> = sockets.iter().flat_map(|si| &si.associated_pids).collect();
        self.holders = holders.into_iter().map(|&pid| Pid::from_u32(pid)).collect();
        let processes = if cfg!(windows) {
            ProcessesToUpdate::All
        } else {
            self.sys = System::new();
            ProcessesToUpdate::Some(&self.holders)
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

    /// Looks at the listeners, and at each other process that by its name may belong to a
    /// container engine, or keep a tunnel or a forward open.
    pub fn refresh_identities(&mut self, ports: &HashSet<(Pid, u16, &'static str)>) {
        let is_named_so = |pid: &Pid| {
            self.sys.process(*pid).is_some_and(|process| {
                let name = process.name().to_string_lossy();
                container::is_unclear(&name) || tunnel::is_likely(&name)
            })
        };
        let others = self.holders.iter().copied().filter(is_named_so);
        let listeners = ports.iter().map(|&(pid, _, _)| pid);
        let wanted: HashSet<_> = listeners.chain(others).collect();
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
                    let program = Program::of(process);
                    let forwards = forward::read(&program, || environment(pid));
                    let keeper = || forwards.keeper().map(Tunnel::of);
                    self.identities.insert(
                        pid,
                        CachedIdentity {
                            start_time: process.start_time(),
                            name: process.name().to_owned(),
                            checked_at: now,
                            memory: process.memory(),
                            identity: detect(&program),
                            tunnel: tunnel::read(&program).or_else(keeper),
                            forwards,
                            container_engine: container::engine(&program),
                        },
                    );
                }
            }
            for pid in missing {
                self.name_worker(pid, ports);
            }
        }
    }

    /// The tool that opens the TCP listener at this address to the internet.
    pub fn tunnel_to(&self, ip: IpAddr, port: u16) -> Option<&'static str> {
        let tunnels = self.identities.values().filter_map(|known| known.tunnel);
        let opening = tunnels.filter(|tunnel| tunnel.opens(ip, port, is_own));
        // Of several, every scan names the same one.
        opening.map(|tunnel| tunnel.tool).min()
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
}

/// Whether `ip` is an address of this computer. On Windows, those of interfaces without a
/// hardware address are missing.
fn is_own(ip: IpAddr) -> bool {
    let networks = Networks::new_with_refreshed_list();
    let mut own = networks.values().flat_map(|network| network.ip_networks());
    own.any(|own| own.addr == ip)
}

/// The environment of a process. It can hold secrets, so nothing here keeps it.
fn environment(pid: Pid) -> Vec<OsString> {
    let mut system = System::new();
    let kind = ProcessRefreshKind::new().with_environ(UpdateKind::Always);
    system.refresh_processes_specifics(ProcessesToUpdate::Some(&[pid]), true, kind);
    let process = system.process(pid);
    process.map_or_else(Vec::new, |process| process.environ().to_vec())
}

#[cfg(test)]
mod tests {
    use super::is_own;

    #[test]
    fn the_system_knows_its_own_addresses() {
        assert!(cfg!(windows) || is_own([127, 0, 0, 1].into()));
        // Nobody has an address that is meant for documents.
        assert!(!is_own([192, 0, 2, 1].into()));
    }

    /// macOS may ask the user about a program that takes datagrams from others.
    #[cfg(not(target_os = "macos"))]
    #[test]
    fn the_address_that_the_system_sends_from_is_its_own() {
        // Nothing is sent. Without a network there is no such address.
        let socket = std::net::UdpSocket::bind("0.0.0.0:0").unwrap();
        if socket.connect("192.0.2.1:9").is_ok() {
            let own = socket.local_addr().unwrap().ip();
            assert!(is_own(own), "{own}");
        }
    }
}
