//! The processes that hold the sockets.

use std::collections::{HashMap, HashSet};
use std::ffi::OsString;
use std::time::{Duration, Instant};

use netstat2::SocketInfo;
use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind, Users};

use crate::detect::{container, detect, Identity};
use crate::forward::{self, Forwards};
use crate::program::Program;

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
    pub container_engine: Option<&'static str>,
}

/// The processes of the last scan, and what is known of those that it looked at.
pub struct Processes {
    sys: System,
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
    pub fn refresh_identities(
        &mut self,
        sockets: &[SocketInfo],
        ports: &HashSet<(Pid, u16, &'static str)>,
    ) {
        let unclear = sockets.iter().filter_map(|si| {
            let pid = Pid::from_u32(*si.associated_pids.first()?);
            let name = self.sys.process(pid)?.name().to_string_lossy();
            container::is_unclear(&name).then_some(pid)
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
                    let program = Program::of(process);
                    self.identities.insert(
                        pid,
                        CachedIdentity {
                            start_time: process.start_time(),
                            name: process.name().to_owned(),
                            checked_at: now,
                            memory: process.memory(),
                            identity: detect(&program),
                            forwards: forward::read(&program, || environment(pid)),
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

/// The environment of a process. It can hold secrets, so nothing here keeps it.
fn environment(pid: Pid) -> Vec<OsString> {
    let mut system = System::new();
    let kind = ProcessRefreshKind::new().with_environ(UpdateKind::Always);
    system.refresh_processes_specifics(ProcessesToUpdate::Some(&[pid]), true, kind);
    let process = system.process(pid);
    process.map_or_else(Vec::new, |process| process.environ().to_vec())
}
