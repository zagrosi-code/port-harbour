//! Windows, where every scan reads all processes. sysinfo tells their processor time only as a
//! share since the scan before, so it is added up here. Of a process that comes and goes between
//! two scans, Windows tells nothing.

use std::collections::HashMap;
use std::iter::successors;
use std::mem;
use std::time::{Duration, Instant};

use sysinfo::{Process, System};

use super::{Missing, Table, Usage, NOBODY};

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
        hand_over(&before, &mut self.processes);
    }

    fn all(&self) -> Vec<u32> {
        self.processes.keys().copied().collect()
    }

    fn parent(&self, pid: u32) -> Option<u32> {
        // Whoever has lost its parent does not get another one here.
        Some(self.processes.get(&pid)?.parent.unwrap_or(NOBODY))
    }

    fn usage(&self, pid: u32) -> Result<Usage, Missing> {
        let known = self.processes.get(&pid);
        known.map_or(Err(Missing::Ended), |known| known.usage)
    }
}

/// On the other systems, whoever ends leaves its time to its parent. If that has ended too, the time
/// goes to the nearest one above it that is still there.
fn hand_over(ended: &HashMap<u32, Known>, processes: &mut HashMap<u32, Known>) {
    for gone in ended.values() {
        let Ok(usage) = gone.usage else { continue };
        // Numbers that were given out again can make a circle.
        let mut above = successors(gone.parent, |pid| ended.get(pid)?.parent).take(ended.len());
        let heir = above.find(|pid| processes.contains_key(pid));
        let heir = heir.and_then(|pid| processes.get_mut(&pid));
        if let Some(Ok(heir)) = heir.map(|heir| &mut heir.usage) {
            heir.left_by_children += usage.time + usage.left_by_children;
        }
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

    fn known(parent: u32, usage: Result<Usage, Missing>) -> Known {
        Known {
            parent: Some(parent),
            usage,
        }
    }

    fn worked(seconds: u64) -> Result<Usage, Missing> {
        Ok(Usage {
            time: Duration::from_secs(seconds),
            ..Usage::default()
        })
    }

    /// npm starts its jobs below a shell, and both end together.
    #[test]
    fn time_goes_to_the_nearest_one_above_that_is_still_there() {
        let mut now = HashMap::from([(1, known(0, worked(0))), (100, known(1, worked(7)))]);
        let ended = HashMap::from([
            (101, known(100, worked(1))),
            (102, known(101, worked(2))),
            (103, known(102, worked(4))),
            (201, known(100, Err(Missing::Hidden))),
            (202, known(201, worked(8))),
            // Numbers that were given out again can make a circle.
            (301, known(302, worked(16))),
            (302, known(301, worked(16))),
        ]);
        hand_over(&ended, &mut now);
        let left = [1, 100].map(|pid| now[&pid].usage.unwrap().left_by_children.as_secs());
        assert_eq!(left, [0, 15]);
    }

    /// Another process can have the number of its parent by now, and is not its parent.
    #[test]
    fn whoever_lost_its_parent_has_none() {
        let mut lost = known(0, worked(1));
        lost.parent = None;
        let taken = Taken {
            at: None,
            processes: HashMap::from([(100, known(4, worked(1))), (101, lost)]),
        };
        let parents = [100, 101, 102].map(|pid| taken.parent(pid));
        assert_eq!(parents, [Some(4), Some(NOBODY), None]);
    }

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
