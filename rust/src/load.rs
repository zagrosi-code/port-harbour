//! The load of a server: the memory and the processor time of its process and of all that it
//! started, since many servers leave the work to others.

mod steps;
mod table;
mod work;

use std::collections::{HashMap, HashSet};
use std::iter::successors;
use std::mem;
use std::time::Instant;

use serde::Serialize;
use sysinfo::System;

use crate::processes::IDENTITY_TTL;
use steps::settle;
use table::{Missing, SystemTable, Table, NOBODY};
use work::Work;

/// All servers are looked at together once in so many seconds, and not at every scan: where they
/// have hundreds of processes, that would take more than a tenth of its time.
const ROUND: u64 = 3;
/// The first process of a Unix system. All others come from it, and it takes in whoever lost its
/// parent, so it has the whole computer below it.
const FIRST: u32 = 1;

/// Both numbers move in steps, so that a list in their order stays calm.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct Load {
    /// What several processes share counts for each of them.
    pub memory_bytes: u64,
    /// 100 is one processor core that is busy all the time. Only a second look can tell.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cpu_percent: Option<u64>,
    /// How many processes this is, those that hold the socket among them.
    pub processes: usize,
}

/// The loads of the servers, and what the next look at them needs.
#[derive(Default)]
pub struct Loads<T = SystemTable> {
    table: T,
    began_at: Option<Instant>,
    /// Everybody on the system's list. To know their parents costs less than to ask for them.
    processes: HashMap<u32, Process>,
    asked_at: Option<Instant>,
    /// What is known of each server, by its `heads`.
    known: HashMap<Vec<u32>, Known>,
}

struct Process {
    parent: Option<u32>,
    /// When it was on the list for the first time.
    since: Instant,
}

/// What is known of a server since the last look at it.
#[derive(Default)]
struct Known {
    /// In which round that look was, and when.
    round: u64,
    looked_at: Option<Instant>,
    /// Who had ended by then, though it was still on the system's list.
    ended: HashSet<u32>,
    work: Work,
    load: Option<Load>,
}

impl<T: Table> Loads<T> {
    /// Takes over what the scan has read of all processes. Only Windows does that.
    pub fn read(&mut self, system: &System) {
        self.table.read(system);
    }

    /// Looks at the `servers`, each of them given by the processes that hold its socket.
    pub fn refresh(&mut self, servers: HashSet<Vec<u32>>) {
        self.refresh_at(Instant::now(), servers);
    }

    /// The load of the processes that hold a socket, as far as the system tells it.
    pub fn of(&self, owners: &[u32]) -> Option<Load> {
        self.known.get(&self.heads(owners))?.load
    }

    fn refresh_at(&mut self, now: Instant, servers: HashSet<Vec<u32>>) {
        let began_at = *self.began_at.get_or_insert(now);
        let round = (now - began_at).as_secs() / ROUND;
        let is_done = |owners: &Vec<u32>| {
            let is_listed = |pid| self.processes.contains_key(pid);
            owners.iter().all(is_listed) && self.is_done(&self.heads(owners), round)
        };
        if servers.iter().all(is_done) {
            return;
        }
        self.refresh_processes(now);
        let mut servers: HashSet<_> = servers.iter().map(|owners| self.heads(owners)).collect();
        self.known.retain(|heads, _| servers.contains(heads));
        servers.retain(|heads| !self.is_done(heads, round));
        let mut children: HashMap<_, Vec<u32>> = HashMap::new();
        for (&pid, process) in &self.processes {
            children.entry(process.parent).or_default().push(pid);
        }
        for heads in servers {
            let family = family(&heads, &children);
            let known = self.known.entry(heads).or_default();
            known.round = round;
            known.look(now, &family, &self.table, &self.processes);
        }
    }

    /// Those of the `owners` that are still there and that have no other one of them above them. The
    /// helpers of a server can hold its socket too, and it stays the same one while they come and go.
    fn heads(&self, owners: &[u32]) -> Vec<u32> {
        let is_head = |pid: &&u32| {
            let is_owner = |above| above != **pid && owners.contains(&above);
            self.processes.contains_key(pid) && !self.above(**pid).any(is_owner)
        };
        owners.iter().filter(is_head).copied().collect()
    }

    /// Whoever started a process, then whoever started that one, and so on.
    fn above(&self, pid: u32) -> impl Iterator<Item = u32> + '_ {
        let parent = |pid: &u32| {
            let parent = self.processes.get(pid)?.parent;
            // On macOS the kernel is on the list too, as its own parent.
            parent.filter(|parent| *parent != NOBODY)
        };
        // Numbers that were given out again can make a circle.
        successors(parent(&pid), parent).take(self.processes.len())
    }

    /// Whether a server needs no look in this round. Whoever has just come does not wait for its
    /// processor time until the next one.
    fn is_done(&self, heads: &[u32], round: u64) -> bool {
        self.known.get(heads).is_some_and(|known| {
            let is_complete = known.load.is_none_or(|load| load.cpu_percent.is_some());
            is_complete && known.round == round
        })
    }

    /// Finds out who is there, and who started whom.
    fn refresh_processes(&mut self, now: Instant) {
        // The system gives a number out again some time after its process has ended.
        let is_due = self.asked_at.is_none_or(|at| now - at >= IDENTITY_TTL);
        if is_due {
            self.asked_at = Some(now);
        }
        let all: HashSet<_> = self.table.all().into_iter().collect();
        self.processes.retain(|pid, _| all.contains(pid));
        for &pid in &all {
            let process = self.processes.entry(pid).or_insert(Process {
                parent: None,
                since: now,
            });
            // Whoever lost its parent has another one now.
            process.parent = process.parent.filter(|parent| all.contains(parent));
            if is_due || process.parent.is_none() {
                // One that is just ending is still listed, but macOS tells nothing about it.
                process.parent = self.table.parent(pid).or(process.parent);
            }
        }
    }
}

impl Known {
    /// Asks the `family`, in which parents come before their children. So nobody who ends meanwhile
    /// counts twice, by itself and by the time that it leaves to its parent.
    fn look(
        &mut self,
        now: Instant,
        family: &[u32],
        table: &impl Table,
        processes: &HashMap<u32, Process>,
    ) {
        let since = |pid| processes.get(&pid).map(|process| process.since);
        let has_come_after = |look: Option<_>, pid| look.is_some() && since(pid) > look;
        let last_look = self.looked_at.replace(now);
        // Whoever came after this look has only new time. Until one has counted, the last one has to
        // do, or a server that starts jobs all the time would never get a number.
        let compared_with = self.work.last_look().or(last_look);
        let had_ended = mem::take(&mut self.ended);
        let mut usages = HashMap::new();
        let mut is_time_complete = true;
        for &pid in family {
            match table.usage(pid) {
                Ok(usage) => {
                    usages.insert(pid, Some(usage));
                }
                Err(Missing::Ended) => {
                    self.ended.insert(pid);
                    if had_ended.contains(&pid) {
                        // It can stay on the list for long, and leaves its time only after that.
                        usages.insert(pid, None);
                    } else {
                        // Its parent was asked before it, and may not have had its time yet. Unless
                        // all of that is new, it would pass for new work at the next look.
                        is_time_complete &= has_come_after(compared_with, pid);
                    }
                }
                // macOS hides `ps`, which many programs start for a moment. Only one that stays
                // matters.
                Err(Missing::Hidden) if has_come_after(last_look, pid) => {}
                // The rest would pass for the whole.
                Err(Missing::Hidden) => {
                    (self.work, self.load) = Default::default();
                    return;
                }
            }
        }
        // Whoever has ended counts only with its time.
        let sizes = || usages.values().flatten().filter_map(|usage| usage.memory);
        let (memory, processes) = (sizes().sum::<u64>(), sizes().count());
        if is_time_complete {
            self.work.add(now, usages, since);
        }
        let before = self.load;
        self.load = (memory > 0).then(|| Load {
            memory_bytes: settle(memory as f64, before.map(|load| load.memory_bytes)),
            cpu_percent: self
                .work
                .cores()
                .map(|cores| settle(cores * 100.0, before.and_then(|load| load.cpu_percent))),
            processes,
        });
    }
}

/// `heads` and all below them, each after its parent, or nobody if that is everybody.
fn family(heads: &[u32], children: &HashMap<Option<u32>, Vec<u32>>) -> Vec<u32> {
    let mut family = Vec::new();
    if heads.contains(&FIRST) {
        return family;
    }
    let mut seen = HashSet::new();
    let mut open = heads.to_vec();
    while let Some(pid) = open.pop() {
        if seen.insert(pid) {
            family.push(pid);
            open.extend(children.get(&Some(pid)).into_iter().flatten());
        }
    }
    family
}

#[cfg(test)]
mod tests;
