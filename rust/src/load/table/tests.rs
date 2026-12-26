use std::process::{Child, Command, Stdio};
use std::time::Instant;
use std::{env, process, thread};

use sysinfo::{ProcessRefreshKind, ProcessesToUpdate};

use super::*;

/// Set for a child that shall work.
const WORKS: &str = "PORTHARBOUR_TEST_WORKS";

/// Keeps a processor busy for this long. Others can want it too.
fn work(time: Duration) {
    let start = Instant::now();
    while start.elapsed() < time {
        std::hint::spin_loop();
    }
}

/// Does nothing in an ordinary test run.
#[test]
fn work_as_a_child() {
    if env::var_os(WORKS).is_some() {
        work(Duration::from_millis(900));
    }
}

fn child() -> Child {
    let mut child = Command::new(env::current_exe().unwrap());
    child.arg("work_as_a_child").env(WORKS, "1");
    child.stdin(Stdio::null()).stdout(Stdio::null());
    child.spawn().unwrap()
}

/// The processor time of this process or of its children, by another way than the tables take.
#[cfg(unix)]
fn time_of(who: libc::c_int) -> Duration {
    let mut usage = std::mem::MaybeUninit::uninit();
    // SAFETY: the system fills the whole struct.
    let usage: libc::rusage = unsafe {
        assert_eq!(libc::getrusage(who, usage.as_mut_ptr()), 0);
        usage.assume_init()
    };
    let time = |time: libc::timeval| Duration::new(time.tv_sec as u64, time.tv_usec as u32 * 1_000);
    time(usage.ru_utime) + time(usage.ru_stime)
}

#[cfg(unix)]
#[test]
fn the_system_is_understood() {
    let own = process::id();
    let table = SystemTable::default();
    child().wait().unwrap();
    while time_of(libc::RUSAGE_SELF) < Duration::from_millis(500) {
        work(Duration::from_millis(50));
    }
    let times = || [libc::RUSAGE_SELF, libc::RUSAGE_CHILDREN].map(time_of);
    let before = times();
    let usage = table.usage(own).unwrap();
    let after = times();
    // Linux counts in hundredths of a second, and for each of two numbers.
    let slack = Duration::from_millis(30);
    let told = [usage.time, usage.left_by_children];
    for ((before, told), after) in before.into_iter().zip(told).zip(after) {
        assert!(before > Duration::from_millis(100), "{before:?}");
        assert!(
            told + slack >= before && told <= after + slack,
            "{told:?} is not between {before:?} and {after:?}"
        );
    }
    let parent = std::os::unix::process::parent_id();
    assert_eq!(table.parent(own), Some(parent));
    let all = table.all();
    assert!([own, parent, 1].iter().all(|pid| all.contains(pid)));
    let nobody = i32::MAX as u32;
    assert_eq!(table.parent(nobody), None);
    assert_eq!(table.usage(nobody), Err(Missing::Ended));
}

/// Until its parent notices, whoever has ended keeps its number and its time.
#[cfg(unix)]
#[test]
fn an_ended_child_has_its_time_and_no_memory() {
    let table = SystemTable::default();
    let mut child = child();
    let until = Instant::now() + Duration::from_secs(30);
    let usage = loop {
        thread::sleep(Duration::from_millis(20));
        let usage = table.usage(child.id()).unwrap();
        if usage.memory == 0 {
            break usage;
        }
        assert!(Instant::now() < until, "{usage:?}");
    };
    assert!(usage.time > Duration::from_millis(100), "{usage:?}");
    child.wait().unwrap();
    assert_eq!(table.usage(child.id()), Err(Missing::Ended));
}

/// Only root hears more there.
#[cfg(target_os = "macos")]
#[test]
fn macos_says_little_about_the_processes_of_others() {
    let table = SystemTable::default();
    assert_eq!(table.parent(1), Some(0));
    // SAFETY: this asks for a number and touches nothing.
    if unsafe { libc::geteuid() } != 0 {
        assert_eq!(table.usage(1), Err(Missing::Hidden));
    }
}

#[test]
fn the_shares_that_sysinfo_tells_add_up_to_a_time() {
    let own = process::id();
    let mut system = System::new();
    let mut table = windows::Taken::default();
    let mut child = child();
    let mut look = |pid| {
        let kind = ProcessRefreshKind::new().with_memory().with_cpu();
        system.refresh_processes_specifics(ProcessesToUpdate::All, true, kind);
        table.read(&system);
        assert!(table.all().contains(&own));
        assert_eq!(table.usage(i32::MAX as u32), Err(Missing::Ended));
        (table.usage(pid), table.parent(pid))
    };
    let start = Instant::now();
    let (first, parent) = look(child.id());
    assert_eq!(parent, Some(own));
    // The share of the first look has no beginning.
    assert_eq!(first.unwrap().time, Duration::ZERO);
    // macOS, where only this test asks sysinfo, tells the first share one look later.
    for _ in 0..2 {
        thread::sleep(Duration::from_millis(250));
        let memory = look(own).0.unwrap().memory;
        assert!((100_000..1 << 40).contains(&memory), "{memory}");
    }
    let seen = look(child.id()).0.unwrap().time;
    assert!(seen > Duration::from_millis(30), "{seen:?}");
    assert!(seen < start.elapsed() * 2, "{seen:?}");

    let before = look(own).0.unwrap().left_by_children;
    child.wait().unwrap();
    let after = look(own).0.unwrap().left_by_children;
    assert!(after - before >= seen, "{after:?} - {before:?} < {seen:?}");
}
