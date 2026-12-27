//! The processes that may keep a tunnel without a socket, which is what shows all others.

use std::fs;
use std::path::Path;
use std::time::{Duration, Instant};

use sysinfo::{Pid, Process, ProcessRefreshKind, ProcessesToUpdate, System};

use crate::tunnel;

/// As they were when all processes were looked through.
#[derive(Default)]
pub struct Quiet {
    looked_at: Option<Instant>,
    pids: Vec<Pid>,
}

impl Quiet {
    /// Looks again if the last time is longer ago than `age`.
    pub fn within(&mut self, age: Duration) -> &[Pid] {
        if self.looked_at.is_none_or(|at| at.elapsed() >= age) {
            let mut all = System::new();
            let names = ProcessRefreshKind::new();
            all.refresh_processes_specifics(ProcessesToUpdate::All, true, names);
            self.pids = among(&all);
            self.looked_at = Some(Instant::now());
        }
        &self.pids
    }
}

pub fn among(all: &System) -> Vec<Pid> {
    let is_quiet = |process: &&Process| {
        // Linux lists threads too.
        process.thread_kind().is_none()
            && tunnel::is_quiet(&process.name().to_string_lossy())
            && !PROC.is_some_and(|folder| is_elsewhere(folder.as_ref(), process.pid()))
    };
    let quiet = all.processes().values().filter(is_quiet);
    quiet.map(Process::pid).collect()
}

/// Where Linux tells about its processes. On another system any user could make such a folder,
/// and so hide a tunnel.
const PROC: Option<&str> = if cfg!(target_os = "linux") {
    Some("/proc")
} else {
    None
};

/// Whether a process is on another network than this one, so that it leads to other ports. Linux
/// lists what runs in containers too, and some of them are on the network of the computer.
fn is_elsewhere(folder: &Path, pid: Pid) -> bool {
    let pid = pid.to_string();
    let network = |process: &str| fs::read_link(folder.join(process).join("ns/net"));
    if let (Ok(network), Ok(own)) = (network(&pid), network("self")) {
        return network != own;
    }
    // Of another user's process, the network is not told. Most containers have their own.
    let status = fs::read_to_string(folder.join(pid).join("status"));
    status.is_ok_and(|status| has_inner_number(&status))
}

/// Whether a process has a second number, which is the one that a container knows it by.
fn has_inner_number(status: &str) -> bool {
    let numbers = status.lines().find_map(|line| line.strip_prefix("NSpid:"));
    numbers.is_some_and(|numbers| numbers.split_whitespace().count() > 1)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn whoever_starts_later_is_found_too() {
        let gone = Pid::from_u32(u32::MAX);
        let mut quiet = Quiet {
            looked_at: Some(Instant::now()),
            pids: vec![gone],
        };
        assert_eq!(quiet.within(Duration::from_secs(60)), [gone]);
        assert!(!quiet.within(Duration::ZERO).contains(&gone));
        assert!(quiet.looked_at.unwrap().elapsed() < Duration::from_secs(60));
    }

    #[test]
    fn a_process_in_a_container_has_two_numbers() {
        let status = |numbers| format!("Name:\ttailscale\nPid:\t4242\n{numbers}VmPeak:\t1 kB\n");
        assert!(has_inner_number(&status(
            "NStgid:\t4242\t7\nNSpid:\t4242\t7\n"
        )));
        // One container can be inside of another.
        assert!(has_inner_number(&status("NSpid:\t4242\t70\t1\n")));
        assert!(!has_inner_number(&status("NStgid:\t4242\nNSpid:\t4242\n")));
        // Linux says so since version 4.1.
        assert!(!has_inner_number(&status("")));
    }

    #[test]
    fn only_linux_is_asked_for_its_folder() {
        // Elsewhere another user could make one, and so hide a tunnel.
        assert_eq!(PROC.is_some(), cfg!(target_os = "linux"));
        let own = Pid::from_u32(std::process::id());
        assert!(!PROC.is_some_and(|folder| is_elsewhere(folder.as_ref(), own)));
    }

    #[cfg(unix)]
    #[test]
    fn the_network_counts_and_not_the_container() {
        let folder = std::env::temp_dir().join(format!("harbour-networks-{}", std::process::id()));
        let process = |name: &str, network: Option<&str>, numbers: &str| {
            let folder = folder.join(name);
            fs::create_dir_all(folder.join("ns")).unwrap();
            fs::write(folder.join("status"), format!("NSpid:\t{numbers}\n")).unwrap();
            if let Some(network) = network {
                std::os::unix::fs::symlink(network, folder.join("ns/net")).unwrap();
            }
        };
        let (ours, other) = (Some("net:[4026531840]"), Some("net:[4026532601]"));
        process("self", ours, "5");
        process("10", ours, "10");
        process("11", ours, "11\t7");
        process("12", other, "12");
        process("13", other, "13\t7");
        // Linux does not tell the network of another user's process.
        process("14", None, "14");
        process("15", None, "15\t7");
        let are_elsewhere =
            || [10, 11, 12, 13, 14, 15].map(|pid| is_elsewhere(&folder, Pid::from_u32(pid)));
        let known = are_elsewhere();
        fs::remove_dir_all(folder.join("self")).unwrap();
        let own_is_not_known = are_elsewhere();
        fs::remove_dir_all(&folder).unwrap();
        assert_eq!(known, [false, false, true, true, false, true]);
        assert_eq!(own_is_not_known, [false, true, false, true, false, true]);
    }
}
