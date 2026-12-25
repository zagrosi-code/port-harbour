//! Stopping a listener's process.

use std::fmt;

use anyhow::{ensure, Context, Result};
use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, Signal, System, UpdateKind};

use crate::conn::Conn;
use crate::detect::container;
use crate::program::Program;

#[derive(Clone, Debug, PartialEq)]
pub struct KillTarget {
    pub start_time: u64,
    pub pid: u32,
    pub name: String,
    pub port: u16,
}

impl fmt::Display for KillTarget {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        write!(f, "{} (PID {})", self.name, self.pid)
    }
}

pub const FORWARD_NOTICE: &str = "Stop this forward in the tool that started it";
pub const TUNNEL_NOTICE: &str = "Stop this forward or tunnel in the tool that started it";
pub const CONTAINER_NOTICE: &str = "Stop the container instead of its engine";

#[cfg(windows)]
pub const TERMINATION_LABEL: &str = "Force terminate";
#[cfg(not(windows))]
pub const TERMINATION_LABEL: &str = "SIGTERM";

/// What to say instead of stopping `pid`, if it keeps a forward, on any port, or a tunnel
/// open.
pub fn keeper_notice(conns: &[Conn], pid: u32) -> Option<&'static str> {
    let own = || conns.iter().filter(|c| c.pid == Some(pid));
    if own().any(|c| c.forward.is_some()) {
        Some(FORWARD_NOTICE)
    } else {
        own().any(|c| c.tunnel.is_some()).then_some(TUNNEL_NOTICE)
    }
}

/// What to say instead of stopping `pid`, if it does more than serve one port.
pub fn refusal(conns: &[Conn], pid: u32) -> Option<&'static str> {
    if let Some(notice) = keeper_notice(conns, pid) {
        return Some(notice);
    }
    // A row can be old, and that of a connection can go by the name alone.
    let system = observe(pid);
    let process = system.process(Pid::from_u32(pid))?;
    container::engine(&Program::of(process)).map(|_| CONTAINER_NOTICE)
}

/// Reads one process as it is now.
fn observe(pid: u32) -> System {
    let mut system = System::new();
    let kind = ProcessRefreshKind::new()
        .with_exe(UpdateKind::Always)
        .with_cmd(UpdateKind::Always);
    system.refresh_processes_specifics(ProcessesToUpdate::Some(&[Pid::from_u32(pid)]), true, kind);
    system
}

fn verify_target<'a>(target: &KillTarget, system: &'a System) -> Result<&'a sysinfo::Process> {
    ensure!(
        target.pid != 0 && (!cfg!(unix) || target.pid <= i32::MAX as u32) && target.start_time != 0,
        "invalid process identity"
    );
    let process = system
        .process(Pid::from_u32(target.pid))
        .context("process has exited")?;
    ensure!(
        process.start_time() == target.start_time
            && process.name().to_string_lossy() == target.name,
        "process identity changed"
    );
    Ok(process)
}

pub fn terminate(target: &KillTarget) -> Result<()> {
    // A confirmation can stay open across many scans. Verify against a fresh
    // process observation immediately before signalling the selected PID.
    let current = observe(target.pid);
    let process = verify_target(target, &current)?;
    let signal = if cfg!(windows) {
        Signal::Kill
    } else {
        Signal::Term
    };
    ensure!(
        process.kill_with(signal) == Some(true),
        "could not terminate PID {}",
        target.pid
    );
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn confirmation_requires_the_original_process_identity() {
        let pid = std::process::id();
        let system = observe(pid);
        let current = system.process(Pid::from_u32(pid)).unwrap();
        let mut target = KillTarget {
            pid,
            start_time: current.start_time(),
            name: current.name().to_string_lossy().into_owned(),
            port: 80,
        };
        assert!(verify_target(&target, &system).is_ok());
        target.start_time += 1;
        assert!(verify_target(&target, &system).is_err());
        target.start_time = current.start_time();
        target.name.push('!');
        assert!(verify_target(&target, &system).is_err());
        target.pid = 0;
        assert!(verify_target(&target, &system).is_err());
        target.pid = pid;
        assert!(verify_target(&target, &System::new()).is_err());
    }
}
