mod ended;
mod time;

use std::cell::{Cell, RefCell};
use std::time::Duration;

use super::table::Usage;
use super::*;

/// What the system says about a process: its parent, and what it takes.
type Answers = (u32, Result<Usage, Missing>);

/// The processes of a computer that is only thought of.
#[derive(Default)]
struct Imagined {
    processes: RefCell<HashMap<u32, Answers>>,
    /// Whose parent somebody asked for, and whose usage.
    asked: RefCell<Vec<u32>>,
    used: RefCell<Vec<u32>>,
    /// All of these end right after a question about somebody.
    ends: RefCell<HashMap<u32, Vec<u32>>>,
    /// Whether the system does not tell who is there.
    is_silent: Cell<bool>,
}

impl Imagined {
    /// Whoever ends leaves its time to its parent, and its children to the first process.
    fn end(&self, pid: u32) {
        let mut processes = self.processes.borrow_mut();
        let (parent, usage) = processes.remove(&pid).unwrap();
        if let (Ok(usage), Some((_, Ok(parent)))) = (usage, processes.get_mut(&parent)) {
            parent.left_by_children += usage.time + usage.left_by_children;
        }
        for (parent, _) in processes.values_mut() {
            if *parent == pid {
                *parent = FIRST;
            }
        }
    }
}

impl Table for Imagined {
    fn all(&self) -> Vec<u32> {
        if self.is_silent.get() {
            return Vec::new();
        }
        self.processes.borrow().keys().copied().collect()
    }

    /// Like macOS, which tells nothing about one that is just ending.
    fn parent(&self, pid: u32) -> Option<u32> {
        self.asked.borrow_mut().push(pid);
        let (parent, usage) = *self.processes.borrow().get(&pid)?;
        (usage != Err(Missing::Ended)).then_some(parent)
    }

    fn usage(&self, pid: u32) -> Result<Usage, Missing> {
        self.used.borrow_mut().push(pid);
        let process = self.processes.borrow().get(&pid).copied();
        let ending = self.ends.borrow_mut().remove(&pid);
        for ending in ending.into_iter().flatten() {
            self.end(ending);
        }
        process.ok_or(Missing::Ended)?.1
    }
}

/// Loads of imagined processes, at a time that a test moves on.
struct Trial {
    loads: Loads<Imagined>,
    now: Instant,
}

impl Trial {
    /// Each process with its parent and its memory in MB.
    fn of(processes: &[(u32, u32, u64)]) -> Self {
        let mut trial = Self {
            loads: Loads::default(),
            now: Instant::now(),
        };
        for &(pid, parent, megabytes) in processes {
            trial.start(pid, parent, megabytes);
        }
        trial
    }

    fn start(&mut self, pid: u32, parent: u32, megabytes: u64) {
        let usage = Usage {
            memory: Some(megabytes * 1_000_000),
            time: Duration::ZERO,
            left_by_children: Duration::ZERO,
        };
        self.processes().insert(pid, (parent, Ok(usage)));
    }

    fn processes(&mut self) -> &mut HashMap<u32, Answers> {
        self.loads.table.processes.get_mut()
    }

    fn children(&mut self, of: u32) -> Vec<u32> {
        let processes = self.processes().iter();
        let children = processes.filter(|(_, (parent, _))| *parent == of);
        let mut children: Vec<_> = children.map(|(pid, _)| *pid).collect();
        children.sort_unstable();
        children
    }

    /// A server and all below it.
    fn family(&mut self, server: u32) -> Vec<u32> {
        let mut family = vec![server];
        let mut done = 0;
        while let Some(&pid) = family.get(done) {
            family.extend(self.children(pid));
            done += 1;
        }
        family
    }

    fn usage(&mut self, pid: u32) -> &mut Usage {
        let (_, usage) = self.processes().get_mut(&pid).unwrap();
        usage.as_mut().unwrap()
    }

    fn work(&mut self, pid: u32, seconds: f64) {
        self.usage(pid).time += Duration::from_secs_f64(seconds);
    }

    fn end(&mut self, pid: u32) {
        self.loads.table.end(pid);
    }

    /// The server itself stays, and maybe whoever has children.
    fn can_end(&mut self, pid: u32, parents_stay: bool) -> bool {
        pid != 100 && (!parents_stay || self.children(pid).is_empty())
    }

    /// Lets these end too during the next look, right after the question about `asked`.
    fn end_after(&mut self, asked: u32, pids: &[u32]) {
        let ends = self.loads.table.ends.get_mut();
        ends.entry(asked).or_default().extend(pids);
    }

    /// Looks again after this many seconds.
    fn look(&mut self, seconds: f64, servers: &[&[u32]]) -> Vec<Option<Load>> {
        self.now += Duration::from_secs_f64(seconds);
        let wanted = servers.iter().map(|owners| owners.to_vec()).collect();
        self.loads.refresh_at(self.now, wanted);
        let load = |owners: &&[u32]| self.loads.of(owners);
        servers.iter().map(load).collect()
    }

    fn cpu(&mut self, seconds: f64, server: u32) -> Option<u64> {
        self.look(seconds, &[&[server]])[0]?.cpu_percent
    }

    /// The memory in MB and the number of processes.
    fn size(&mut self, seconds: f64, server: u32) -> Option<(u64, usize)> {
        size(&self.look(seconds, &[&[server]])[0])
    }
}

fn size(load: &Option<Load>) -> Option<(u64, usize)> {
    load.map(|load| (load.memory_bytes / 1_000_000, load.processes))
}

#[test]
fn a_load_holds_all_that_a_server_started() {
    // 100 started 101, that started 102 and 103, and 200 has nothing to do with them.
    let mut trial = Trial::of(&[
        (1, 0, 20),
        (100, 1, 10),
        (101, 100, 20),
        (102, 101, 30),
        (103, 101, 40),
        (200, 1, 50),
    ]);
    let servers: [&[u32]; 3] = [&[100], &[200], &[101]];
    let loads = trial.look(0.0, &servers);
    let sizes: Vec<_> = loads.iter().map(size).collect();
    assert_eq!(sizes, [Some((100, 4)), Some((50, 1)), Some((90, 3))]);
    let cpu = |load: &Option<Load>| load.unwrap().cpu_percent;
    assert!(loads.iter().all(|load| cpu(load).is_none()));

    trial.work(103, 1.0);
    trial.work(100, 0.5);
    let shares: Vec<_> = trial.look(1.0, &servers).iter().map(cpu).collect();
    assert_eq!(shares, [Some(150), Some(0), Some(100)]);
}

#[test]
fn each_process_counts_once_however_many_hold_the_port() {
    let mut trial = Trial::of(&[(100, 1, 10), (101, 100, 20), (102, 100, 20), (300, 1, 5)]);
    let loads = trial.look(0.0, &[&[100, 101, 102], &[101, 102], &[100, 300]]);
    let sizes: Vec<_> = loads.iter().map(size).collect();
    assert_eq!(sizes, [Some((50, 3)), Some((40, 2)), Some((55, 4))]);
}

#[test]
fn a_server_stays_the_same_while_helpers_that_hold_its_socket_come_and_go() {
    let mut trial = Trial::of(&[(1, 0, 1), (100, 1, 10), (101, 100, 20), (102, 100, 20)]);
    trial.work(101, 60.0);
    trial.look(0.0, &[&[100, 101, 102]]);
    trial.work(102, 1.5);
    let mut seen = Vec::new();
    let mut look = |trial: &mut Trial, owners: &[u32]| {
        let load = trial.look(1.0, &[owners])[0];
        seen.push((size(&load), load.unwrap().cpu_percent));
    };
    look(&mut trial, &[100, 101, 102]);
    trial.end(101);
    look(&mut trial, &[100, 102]);
    trial.start(103, 100, 20);
    look(&mut trial, &[100, 102, 103]);
    let steady = (Some((50, 3)), Some(150));
    assert_eq!(seen[..2], [steady; 2]);
    assert_eq!(seen[2], (Some((50, 3)), Some(50)));
}

/// A server can start its helpers by a shell, which does not hold its socket.
#[test]
fn a_server_stays_the_same_while_helpers_below_a_shell_come_and_go() {
    let mut trial = Trial::of(&[(1, 0, 1), (100, 1, 10), (101, 100, 20), (102, 101, 5)]);
    trial.look(0.0, &[&[100, 102]]);
    trial.work(100, 3.0);
    trial.end(102);
    let load = trial.look(3.0, &[&[100]])[0];
    assert_eq!(size(&load), Some((30, 2)));
    assert_eq!(load.unwrap().cpu_percent, Some(100));
}

/// The sockets are read first, so a helper can have ended when its server is looked at.
#[test]
fn a_server_stays_the_same_when_a_helper_ends_between_its_socket_and_the_look() {
    for ends_during_the_look in [false, true] {
        let mut trial = Trial::of(&[(1, 0, 1), (100, 1, 10), (101, 100, 20), (102, 101, 5)]);
        let owners: &[u32] = &[100, 101, 102];
        for seconds in [0.0, 3.0] {
            trial.look(seconds, &[owners]);
            trial.work(100, 1.5);
        }
        if ends_during_the_look {
            trial.end_after(100, &[102]);
        } else {
            trial.end(102);
        }
        let load = trial.look(3.0, &[owners])[0];
        assert_eq!(size(&load), Some((30, 2)), "{ends_during_the_look}");
        assert_eq!(load.unwrap().cpu_percent, Some(50));
    }
}

#[test]
fn all_servers_are_looked_at_together_and_not_at_every_scan() {
    let mut trial = Trial::of(&[(1, 0, 20), (100, 1, 10), (200, 1, 20), (300, 1, 30)]);
    trial.processes().insert(201, (200, Err(Missing::Hidden)));
    let mut used = |seconds, servers: &[&[u32]]| {
        trial.look(seconds, servers);
        let mut used = trial.loads.table.used.take();
        used.sort_unstable();
        used
    };
    // Nothing will be known of the first process, of one with a hidden child, and of nobody.
    let servers: [&[u32]; 4] = [&[100], &[200], &[1], &[]];
    assert_eq!(used(0.0, &servers), [100, 200, 201]);
    // The processor time of the other one takes a second look.
    assert_eq!(used(1.0, &servers), [100]);
    assert_eq!(used(1.9, &servers), [0; 0]);
    assert_eq!(used(0.1, &servers), [100, 200, 201]);
    // Whoever is new does not wait, and makes nobody else hurry.
    let servers: [&[u32]; 2] = [&[100], &[300]];
    assert_eq!(used(1.0, &servers), [300]);
    assert_eq!(used(1.0, &servers), [300]);
    assert_eq!(used(1.0, &servers), [100, 300]);
}

#[test]
fn nothing_is_known_while_the_system_does_not_tell_who_is_there() {
    let mut trial = Trial::of(&[(1, 0, 1), (100, 1, 10), (101, 100, 20)]);
    trial.work(101, 60.0);
    trial.cpu(0.0, 100);
    trial.loads.table.is_silent.set(true);
    assert_eq!(trial.look(3.0, &[&[100]]), [None]);
    trial.loads.table.is_silent.set(false);
    let load = trial.look(1.0, &[&[100]])[0].unwrap();
    assert_eq!((load.processes, load.cpu_percent), (2, None));
    assert_eq!(trial.cpu(1.0, 100), Some(0));
}

#[test]
fn a_parent_is_asked_for_once_and_after_a_while_again() {
    let mut trial = Trial::of(&[(1, 0, 1), (100, 1, 10), (101, 100, 20), (102, 101, 30)]);
    let asked = |trial: &mut Trial| {
        let mut asked = trial.loads.table.asked.take();
        asked.retain(|&pid| pid != FIRST);
        asked.sort_unstable();
        asked
    };
    trial.size(0.0, 100);
    assert_eq!(asked(&mut trial), [100, 101, 102]);
    // Whoever has lost its parent is asked for at once.
    trial.end(101);
    assert_eq!(trial.size(3.0, 100), Some((10, 1)));
    assert_eq!(asked(&mut trial), [102]);

    // A number that somebody else has by now is found out later.
    trial.start(101, 100, 20);
    assert_eq!(trial.size(3.0, 100), Some((30, 2)));
    trial.start(101, 1, 20);
    assert_eq!(trial.size(3.0, 100), Some((30, 2)));
    assert_eq!(trial.size(IDENTITY_TTL.as_secs_f64(), 100), Some((10, 1)));
}

#[test]
fn nothing_is_said_about_a_sum_that_lacks_a_part() {
    let mut trial = Trial::of(&[(1, 0, 20), (100, 1, 10), (101, 100, 20), (200, 1, 50)]);
    trial.processes().insert(102, (101, Err(Missing::Hidden)));
    let servers: [&[u32]; 5] = [&[100], &[102], &[1], &[999], &[200]];
    // The first process of the system would have to answer for the whole computer.
    let sizes: Vec<_> = trial.look(0.0, &servers).iter().map(size).collect();
    assert_eq!(sizes, [None, None, None, None, Some((50, 1))]);
    // The part shows up, with all that it did so far.
    trial.start(102, 101, 6);
    trial.work(102, 60.0);
    assert_eq!(trial.size(3.0, 100), Some((36, 3)));
    assert_eq!(trial.cpu(3.0, 100), Some(0));
}

/// On macOS `ps` belongs to root, and many programs start it for a moment.
#[test]
fn a_hidden_child_that_has_just_come_takes_no_number_away() {
    let mut trial = Trial::of(&[(1, 0, 20), (100, 1, 10)]);
    trial.cpu(0.0, 100);
    trial.work(100, 1.5);
    trial.processes().insert(101, (100, Err(Missing::Hidden)));
    assert_eq!(trial.cpu(3.0, 100), Some(50));
    // This one stays, and nobody knows what it takes.
    assert_eq!(trial.look(3.0, &[&[100]]), [None]);
    // The first look at a server cannot tell who has just come, and the next one can.
    assert_eq!(trial.look(0.0, &[&[100], &[101]]), [None; 2]);
    let mut trial = Trial::of(&[(1, 0, 20), (100, 1, 10)]);
    trial.processes().insert(101, (100, Err(Missing::Hidden)));
    assert_eq!(trial.look(0.0, &[&[100]]), [None]);
    trial.processes().remove(&101);
    trial.processes().insert(102, (100, Err(Missing::Hidden)));
    assert_eq!(trial.size(3.0, 100), Some((10, 1)));
}

#[test]
fn whoever_has_ended_is_no_process_any_more() {
    let mut trial = Trial::of(&[(100, 1, 10), (101, 100, 20)]);
    trial.work(101, 60.0);
    trial.cpu(0.0, 100);
    // Its parent has not noticed yet, so the system still knows its time.
    trial.usage(101).memory = None;
    assert_eq!(trial.size(3.0, 100), Some((10, 1)));
    trial.end(101);
    assert_eq!(trial.cpu(3.0, 100), Some(0));
    // It was on the list, and has ended before the question.
    let mut known = Known::default();
    known.look(trial.now, &[100], &Imagined::default(), &HashMap::new());
    assert_eq!(known.load, None);
}

/// Linux counts what is in the working memory, and swaps out whoever sleeps for long.
#[test]
fn one_without_memory_can_be_there_all_the_same() {
    let mut trial = Trial::of(&[(1, 0, 1), (100, 1, 0), (101, 100, 20)]);
    assert_eq!(trial.size(0.0, 100), Some((20, 2)));
    // A server that takes nothing says nothing.
    trial.end(101);
    assert_eq!(trial.look(3.0, &[&[100]]), [None]);
}

/// On macOS the kernel is its own parent. To go round there for each server takes longer than all
/// the rest.
#[test]
fn the_way_up_ends_before_the_kernel() {
    let mut trial = Trial::of(&[(0, 0, 1), (1, 0, 1), (100, 1, 10), (101, 100, 20)]);
    trial.size(0.0, 101);
    assert_eq!(trial.loads.above(101).collect::<Vec<_>>(), [100, 1]);
}

#[test]
fn a_circle_of_parents_has_an_end() {
    let mut trial = Trial::of(&[(100, 101, 10), (101, 100, 20)]);
    assert_eq!(trial.size(0.0, 100), Some((30, 2)));
}

#[test]
fn numbers_stay_while_they_change_little() {
    let mut trial = Trial::of(&[(100, 1, 120)]);
    let mut memory = |megabytes: u64| {
        trial.usage(100).memory = Some(megabytes * 1_000_000);
        trial.size(3.0, 100).unwrap().0
    };
    assert_eq!([120, 126, 113, 127].map(&mut memory), [120; 4]);
    assert_eq!([128, 124, 138].map(&mut memory), [130, 130, 140]);
}
