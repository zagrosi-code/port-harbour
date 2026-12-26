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
    /// The parent of every process, which costs less to know than to ask.
    parents: HashMap<u32, u32>,
    asked_at: Option<Instant>,
    /// What is known of each server, by its `heads`.
    known: HashMap<Vec<u32>, Known>,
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
            let has_parent = |pid| self.parents.contains_key(pid);
            owners.iter().all(has_parent) && self.is_done(&self.heads(owners), round)
        };
        if servers.iter().all(is_done) {
            return;
        }
        self.refresh_parents(now);
        let mut servers: HashSet<_> = servers.iter().map(|owners| self.heads(owners)).collect();
        self.known.retain(|heads, _| servers.contains(heads));
        servers.retain(|heads| !self.is_done(heads, round));
        let mut children: HashMap<u32, Vec<u32>> = HashMap::new();
        for (&pid, &parent) in &self.parents {
            children.entry(parent).or_default().push(pid);
        }
        // Several servers can have the same process below them.
        let mut usages = HashMap::new();
        for heads in servers {
            let family = family(&heads, &children);
            for &pid in &family {
                usages.entry(pid).or_insert_with(|| self.table.usage(pid));
            }
            let known = self.known.entry(heads).or_default();
            known.round = round;
            known.look(now, &family, &usages);
        }
    }

    /// Those of the `owners` that no other one of them started. The helpers of a server can hold its
    /// socket too, and it stays the same one while they come and go.
    fn heads(&self, owners: &[u32]) -> Vec<u32> {
        let is_head = |pid: &&u32| {
            let parent = self.parents.get(pid);
            !parent.is_some_and(|parent| owners.contains(parent))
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

    /// Finds out who started whom.
    fn refresh_parents(&mut self, now: Instant) {
        // The system gives a number out again some time after its process has ended.
        let is_due = self.asked_at.is_none_or(|at| now - at >= IDENTITY_TTL);
        if is_due {
            self.asked_at = Some(now);
        }
        let all: HashSet<_> = self.table.all().into_iter().collect();
        // Whoever lost its parent has another one now.
        self.parents
            .retain(|pid, parent| all.contains(pid) && all.contains(parent));
        for pid in all {
            if is_due || !self.parents.contains_key(&pid) {
                // A process that has ended can still be listed, but macOS tells its parent no more.
                let parent = self.table.parent(pid);
                self.parents.extend(parent.map(|parent| (pid, parent)));
            }
        }
    }
}

impl Known {
    /// Nothing is known if one of the `family` is hidden, since the rest would pass for the whole.
    fn look(
        &mut self,
        now: Instant,
        family: &HashSet<u32>,
        usages: &HashMap<u32, Result<Usage, Missing>>,
    ) {
        let mut members = HashMap::new();
        for pid in family {
            match usages[pid] {
                Ok(usage) => {
                    members.insert(*pid, usage);
                }
                Err(Missing::Ended) => {}
                Err(Missing::Hidden) => {
                    (self.work, self.load) = Default::default();
                    return;
                }
            }
        }
        // Whoever has ended counts only with its time.
        let sizes = members.values().map(|usage| usage.memory);
        let sizes: Vec<_> = sizes.filter(|&size| size > 0).collect();
        self.work.add(now, members);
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
fn family(heads: &[u32], children: &HashMap<u32, Vec<u32>>) -> HashSet<u32> {
    let mut family = HashSet::new();
    if heads.contains(&FIRST) {
        return family;
    }
    let mut open = heads.to_vec();
    while let Some(pid) = open.pop() {
        if family.insert(pid) {
            open.extend(children.get(&pid).into_iter().flatten());
        }
    }
    family
}

#[cfg(test)]
mod tests;
