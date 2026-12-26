//! The load of a server: the memory and the processor time of its process and of all that it
//! started, since many servers leave the work to others.

mod steps;
mod table;
mod work;

use std::collections::{HashMap, HashSet};
use std::time::Instant;

use serde::Serialize;
use sysinfo::System;

use crate::processes::IDENTITY_TTL;
use steps::settle;
use table::{Missing, SystemTable, Table, Usage};
use work::Work;

/// All servers are looked at together once in so many seconds, and not at every scan: where they
/// have hundreds of processes, that would take more than a tenth of its time.
const ROUND: u64 = 3;
/// How often a look is made at most, since somebody can end during it. Where that happens each
/// time, they live so short that their work matters little.
const TRIES: usize = 3;
/// The first process of a Unix system. All others come from it, and it takes in whoever lost its
/// parent, so it has the whole computer below it.
const FIRST: u32 = 1;

/// Both numbers move in steps, so that a list in their order stays calm.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct Load {
    /// What several processes share can count for each of them.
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

/// What is known of a server since the last look at it, and in which round that was.
#[derive(Default)]
struct Known {
    round: u64,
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
        let families: Vec<_> = servers
            .into_iter()
            .map(|heads| (family(&heads, &children), heads))
            .collect();
        // Several servers can have the same process below them.
        let members = families.iter().flat_map(|(family, _)| family).copied();
        let usages = self.usages(members.collect());
        // Without the list, nobody can tell who has ended and who is new.
        if self.processes.is_empty() {
            self.known.clear();
            return;
        }
        for (family, heads) in families {
            let known = self.known.entry(heads).or_default();
            known.round = round;
            known.look(now, &family, &usages, &self.processes);
        }
    }

    /// What each of `pids` takes. Whoever ends while they are asked would count twice or not at
    /// all, by itself and by the time that it leaves to its parent, so the others are asked again.
    fn usages(&mut self, mut pids: HashSet<u32>) -> HashMap<u32, Result<Usage, Missing>> {
        let mut usages = HashMap::new();
        for _ in 0..TRIES {
            usages = pids
                .iter()
                .map(|&pid| (pid, self.table.usage(pid)))
                .collect();
            let all = self.list();
            let asked = pids.len();
            pids.retain(|pid| all.contains(pid));
            if pids.len() == asked {
                break;
            }
        }
        usages
    }

    /// Those of the `owners` that no other one of them started. The helpers of a server can hold its
    /// socket too, and it stays the same one while they come and go.
    fn heads(&self, owners: &[u32]) -> Vec<u32> {
        let is_head = |pid: &&u32| {
            let parent = self.processes.get(pid).and_then(|process| process.parent);
            !parent.is_some_and(|parent| owners.contains(&parent))
        };
        owners.iter().filter(is_head).copied().collect()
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
        let all = self.list();
        for &pid in &all {
            let process = self.processes.entry(pid).or_insert(Process {
                parent: None,
                since: now,
            });
            // Whoever lost its parent has another one now.
            process.parent = process.parent.filter(|parent| all.contains(parent));
            if is_due || process.parent.is_none() {
                // A process that has ended can still be listed, but macOS tells its parent no more.
                process.parent = self.table.parent(pid).or(process.parent);
            }
        }
    }

    /// The system's list as it is now. Forgets whoever is not on it any more.
    fn list(&mut self) -> HashSet<u32> {
        let all: HashSet<_> = self.table.all().into_iter().collect();
        self.processes.retain(|pid, _| all.contains(pid));
        all
    }
}

impl Known {
    /// Nothing is known if one of the `family` is hidden, since the rest would pass for the whole.
    fn look(
        &mut self,
        now: Instant,
        family: &HashSet<u32>,
        usages: &HashMap<u32, Result<Usage, Missing>>,
        processes: &HashMap<u32, Process>,
    ) {
        let mut members = HashMap::new();
        for pid in family {
            match usages.get(pid) {
                Some(Ok(usage)) => {
                    members.insert(*pid, *usage);
                }
                None | Some(Err(Missing::Ended)) => {}
                Some(Err(Missing::Hidden)) => {
                    (self.work, self.load) = Default::default();
                    return;
                }
            }
        }
        // Whoever has ended counts only with its time.
        let sizes = members.values().map(|usage| usage.memory);
        let sizes: Vec<_> = sizes.filter(|&size| size > 0).collect();
        let since = |pid| processes.get(&pid).map(|process| process.since);
        self.work.add(now, members, since);
        let before = self.load;
        self.load = (!sizes.is_empty()).then(|| Load {
            memory_bytes: settle(
                sizes.iter().sum::<u64>() as f64,
                before.map(|load| load.memory_bytes),
            ),
            cpu_percent: self
                .work
                .cores()
                .map(|cores| settle(cores * 100.0, before.and_then(|load| load.cpu_percent))),
            processes: sizes.len(),
        });
    }
}

/// `heads` and all below them, or nobody if that is everybody.
fn family(heads: &[u32], children: &HashMap<Option<u32>, Vec<u32>>) -> HashSet<u32> {
    let mut family = HashSet::new();
    if heads.contains(&FIRST) {
        return family;
    }
    let mut open = heads.to_vec();
    while let Some(pid) = open.pop() {
        if family.insert(pid) {
            open.extend(children.get(&Some(pid)).into_iter().flatten());
        }
    }
    family
}

#[cfg(test)]
mod tests;
