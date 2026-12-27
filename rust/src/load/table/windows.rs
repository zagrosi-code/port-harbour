//! Windows, where every scan reads all processes. sysinfo tells their processor time only as a
//! share since the scan before, so it is added up here. Of a process that comes and goes between
//! two scans, Windows tells nothing.

use std::collections::HashMap;
use std::mem;
use std::time::{Duration, Instant};

use sysinfo::{Process, System};

use super::{Missing, Table, Usage};

#[derive(Default)]
pub struct Taken {
    at: Option<Instant>,
    processes: HashMap<u32, Known>,
}

struct Known {
    parent: Option<u32>,
    usage: Result<Usage, Missing>,
}

impl Table for Taken {
    fn read(&mut self, system: &System) {
        let now = Instant::now();
        let between = self.at.replace(now).map_or(Duration::ZERO, |at| now - at);
        let mut before = mem::take(&mut self.processes);
        for (pid, process) in system.processes() {
            let pid = pid.as_u32();
            let known = Known {
                parent: parent(system, process),
                usage: usage(process, before.remove(&pid), between),
            };
            self.processes.insert(pid, known);
        }
        // On the other systems, whoever ends leaves its time to its parent.
        for ended in before.into_values() {
            let parent = ended.parent.and_then(|pid| self.processes.get_mut(&pid));
            if let (
                Ok(ended),
                Some(Known {
                    usage: Ok(parent), ..
                }),
            ) = (ended.usage, parent)
            {
                parent.left_by_children += ended.time + ended.left_by_children;
            }
        }
    }

    fn all(&self) -> Vec<u32> {
        self.processes.keys().copied().collect()
    }

    fn parent(&self, pid: u32) -> Option<u32> {
        self.processes.get(&pid)?.parent
    }

    fn usage(&self, pid: u32) -> Result<Usage, Missing> {
        let known = self.processes.get(&pid);
        known.map_or(Err(Missing::Ended), |known| known.usage)
    }
}

/// A process keeps the number of its parent when that has ended, and another one may have it now.
fn parent(system: &System, process: &Process) -> Option<u32> {
    let parent = system.process(process.parent()?)?;
    let is_older = can_be_parent(parent.start_time(), process.start_time());
    is_older.then(|| parent.pid().as_u32())
}

/// A start of 0 is not known.
fn can_be_parent(start: u64, start_of_child: u64) -> bool {
    start_of_child == 0 || start <= start_of_child
}

/// What `process` takes, with the share that it had `between` the scan `before` and this one. The
/// share of a process that is new counts from its start, or from that of the computer.
fn usage(process: &Process, before: Option<Known>, between: Duration) -> Result<Usage, Missing> {
    // Without the right to open it, sysinfo knows no start and takes the time for 0.
    if process.start_time() == 0 {
        return Err(Missing::Hidden);
    }
    let mut usage = Usage {
        memory: Some(process.memory()),
        time: Duration::ZERO,
        left_by_children: Duration::ZERO,
    };
    if let Some(Ok(before)) = before.map(|known| known.usage) {
        usage.time = before.time + between.mul_f32(process.cpu_usage().max(0.0) / 100.0);
        usage.left_by_children = before.left_by_children;
    }
    Ok(usage)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_hidden_child_keeps_its_parent() {
        assert!(can_be_parent(1_700_000_000, 1_700_000_000));
        // Without the right to open one of them, its start is not known.
        assert!(can_be_parent(1_700_000_000, 0));
        assert!(can_be_parent(0, 1_700_000_000));
        // Another process has the number of the parent by now.
        assert!(!can_be_parent(1_700_000_001, 1_700_000_000));
    }
}
