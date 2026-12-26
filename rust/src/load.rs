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
        self.known.get(owners)?.load
    }

    fn refresh_at(&mut self, now: Instant, mut servers: HashSet<Vec<u32>>) {
        let began_at = *self.began_at.get_or_insert(now);
        let round = (now - began_at).as_secs() / ROUND;
        self.known.retain(|owners, _| servers.contains(owners));
        servers.retain(|owners| {
            let known = self.known.get(owners);
            !known.is_some_and(|known| known.is_enough_for(round))
        });
        if servers.is_empty() {
            return;
        }
        self.refresh_parents(now);
        let mut children: HashMap<u32, Vec<u32>> = HashMap::new();
        for (&pid, &parent) in &self.parents {
            children.entry(parent).or_default().push(pid);
        }
        // Several servers can have the same process below them.
        let mut usages = HashMap::new();
        for owners in servers {
            let family = family(&owners, &children);
            for &pid in &family {
                usages.entry(pid).or_insert_with(|| self.table.usage(pid));
            }
            let known = self.known.entry(owners).or_default();
            known.round = round;
            known.look(now, &family, &usages);
        }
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
    /// Whoever has just come does not wait for its processor time until the next round.
    fn is_enough_for(&self, round: u64) -> bool {
        let is_complete = self.load.is_none_or(|load| load.cpu_percent.is_some());
        is_complete && self.round == round
    }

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

/// `owners` and all below them, or nobody if that is everybody.
fn family(owners: &[u32], children: &HashMap<u32, Vec<u32>>) -> HashSet<u32> {
    let mut family = HashSet::new();
    if owners.contains(&FIRST) {
        return family;
    }
    let mut open = owners.to_vec();
    while let Some(pid) = open.pop() {
        if family.insert(pid) {
            open.extend(children.get(&pid).into_iter().flatten());
        }
    }
    family
}

#[cfg(test)]
mod tests;
