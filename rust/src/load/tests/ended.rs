//! Whoever ends while its server is looked at.

use super::*;
use crate::random::numbers;

/// By itself and by what it left to its parent, it would count twice or not at all.
#[test]
fn whoever_ends_during_a_look_counts_once() {
    // If its parent was asked too early, only the next look can tell.
    for (asked, expected) in [
        (101, [Some(50), Some(26), Some(0), Some(0)]),
        (100, [None, Some(26), Some(17), Some(0)]),
    ] {
        let mut trial = Trial::of(&[(1, 0, 1), (100, 1, 10), (101, 100, 10), (102, 100, 10)]);
        trial.work(101, 60.0);
        trial.cpu(0.0, 100);
        trial.work(101, 1.5);
        trial.end_after(asked, &[101]);
        let shares = [3.0; 4].map(|seconds| trial.cpu(seconds, 100));
        assert_eq!(shares, expected, "{asked}");
    }
}

/// The workers of a server can end together, as when it starts again, or one after the other.
#[test]
fn many_can_end_during_a_look() {
    for looks in [
        vec![vec![101, 102, 103]],
        vec![vec![101], vec![102], vec![103]],
    ] {
        let mut trial = Trial::of(&[
            (1, 0, 1),
            (100, 1, 10),
            (101, 100, 10),
            (102, 100, 10),
            (103, 100, 10),
        ]);
        for pid in 101..=103 {
            trial.work(pid, 60.0);
        }
        trial.cpu(0.0, 100);
        assert_eq!(trial.cpu(3.0, 100), Some(0));
        for ending in &looks {
            trial.end_after(100, ending);
            // The number stays.
            assert_eq!(trial.cpu(3.0, 100), Some(0), "{looks:?}");
        }
        let shares = [3.0; 3].map(|seconds| trial.cpu(seconds, 100));
        assert_eq!(shares, [Some(0); 3], "{looks:?}");
    }
}

/// Its time is with the shell by then, which nobody can ask any more.
#[test]
fn a_job_that_ended_just_before_its_shell_brings_no_past_along() {
    let mut trial = Trial::of(&[(1, 0, 1), (100, 1, 10), (101, 100, 10), (102, 101, 10)]);
    trial.work(102, 60.0);
    trial.cpu(0.0, 100);
    trial.end(102);
    trial.end_after(100, &[101]);
    let shares = [3.0; 4].map(|seconds| trial.cpu(seconds, 100));
    assert_eq!(shares, [None, Some(0), Some(0), Some(0)]);
}

#[test]
fn whoever_ends_during_the_first_look_brings_no_past_along() {
    let mut trial = Trial::of(&[(1, 0, 1), (100, 1, 10), (101, 100, 10)]);
    trial.work(101, 60.0);
    trial.end_after(100, &[101]);
    let shares = [0.0, 1.0, 1.0, 3.0].map(|seconds| trial.cpu(seconds, 100));
    assert_eq!(shares, [None, None, Some(0), Some(0)]);
}

#[test]
fn whoever_ends_during_a_look_hides_no_work_of_another_one() {
    // 102 had left its time to 101 when that was asked, and must not be set off again later.
    let mut trial = Trial::of(&[
        (1, 0, 1),
        (100, 1, 10),
        (101, 100, 10),
        (102, 101, 10),
        (103, 101, 10),
    ]);
    trial.work(102, 50.0);
    trial.work(103, 50.0);
    trial.cpu(0.0, 100);
    trial.end_after(100, &[102]);
    trial.cpu(3.0, 100);
    trial.work(103, 3.0);
    trial.end(103);
    assert_eq!(trial.cpu(3.0, 100), Some(50));

    // 100 has the time of 102, and not yet that of 101.
    let mut trial = Trial::of(&[(1, 0, 1), (100, 1, 10), (101, 100, 10), (102, 100, 10)]);
    trial.work(101, 2.0);
    trial.cpu(0.0, 100);
    trial.work(102, 3.0);
    trial.end(102);
    trial.end_after(100, &[101]);
    trial.cpu(3.0, 100);
    assert_eq!(trial.cpu(3.0, 100), Some(50));
}

/// A build starts hundreds of programs that live for a moment. What they did shows one look later.
#[test]
fn jobs_that_come_and_go_hold_no_number_up() {
    let mut trial = Trial::of(&[(1, 0, 1), (100, 1, 10)]);
    trial.cpu(0.0, 100);
    let shares = [101, 102, 103].map(|pid| {
        trial.start(pid, 100, 5);
        trial.work(pid, 1.5);
        trial.end_after(100, &[pid]);
        trial.cpu(3.0, 100)
    });
    assert_eq!(shares, [Some(0), Some(26), Some(50)]);

    // The same if there was none without them before.
    let mut trial = Trial::of(&[(1, 0, 1), (100, 1, 10)]);
    let shares = [101, 102, 103, 104].map(|pid| {
        trial.start(pid, 100, 5);
        trial.work(pid, 0.5);
        trial.end_after(100, &[pid]);
        trial.cpu(1.0, 100)
    });
    assert_eq!(shares, [None, None, Some(50), Some(50)]);
}

/// Goes through random families and compares what is told with what they really did.
#[test]
fn no_work_is_made_up_and_none_is_lost() {
    let mut random = numbers();
    for round in 0..2000 {
        // Whoever ends after its parent leaves its time to somebody who is not asked.
        let parents_stay = round % 2 == 0;
        let mut trial = Trial::of(&[(1, 0, 1), (100, 1, 10)]);
        let mut last_pid = 100;
        // What they did so far, and until the last look.
        let mut work = Duration::ZERO;
        let mut work_before = None;
        let mut starts = None;
        for look in 0..8 {
            let is_last = look == 7;
            for _ in 0..random(7) {
                let family = trial.family(100);
                let pid = family[random(family.len())];
                match random(4) {
                    0 | 1 => {
                        last_pid += 1;
                        trial.start(last_pid, pid, 10);
                    }
                    2 => {
                        let time = Duration::from_millis(random(3000) as u64);
                        trial.usage(pid).time += time;
                        work += time;
                    }
                    _ if trial.can_end(pid, parents_stay) => trial.end(pid),
                    _ => {}
                }
            }
            let family = trial.family(100);
            for _ in 0..random(3) {
                let [asked, ending] = [(); 2].map(|()| family[random(family.len())]);
                let ends = trial.loads.table.ends.get_mut();
                let is_ending = ends.values().flatten().any(|pid| *pid == ending);
                // The last look is a quiet one, after which nothing is missing.
                if !is_last && !is_ending && trial.can_end(ending, parents_stay) {
                    trial.end_after(asked, &[ending]);
                }
            }
            trial.cpu(3.0, 100);
            trial.loads.table.ends.get_mut().clear();
            let known = &trial.loads.known[&vec![100]].work;
            if known.last_look() == Some(trial.now) {
                // What was new at the first look that counted can still count after it.
                let [start, earliest] = *starts.get_or_insert([work, work_before.unwrap_or(work)]);
                let told = known.total;
                assert!(told <= work - earliest, "{round}, {look}: {told:?}");
                let is_all = !is_last || !parents_stay || told >= work - start;
                assert!(is_all, "{round}: {told:?}");
            } else {
                assert!(!is_last, "{round}");
            }
            work_before = Some(work);
        }
    }
}

/// Whoever waits for a device cannot end, and may stay on the system's list for good.
#[test]
fn one_that_cannot_end_holds_no_number_up() {
    let mut trial = Trial::of(&[(1, 0, 1), (100, 1, 10), (101, 100, 10)]);
    trial.work(101, 60.0);
    trial.cpu(0.0, 100);
    assert_eq!(trial.cpu(3.0, 100), Some(0));
    trial.processes().insert(101, (100, Err(Missing::Ended)));
    let shares = [3.0, 3.0, IDENTITY_TTL.as_secs_f64()].map(|seconds| {
        trial.work(100, seconds);
        trial.cpu(seconds, 100)
    });
    assert_eq!(shares, [Some(0), Some(100), Some(100)]);
    // If it ends after all, its past is no new work.
    trial.end(101);
    trial.usage(100).left_by_children += Duration::from_secs(60);
    let shares = [3.0; 2].map(|seconds| trial.cpu(seconds, 100));
    assert_eq!(shares, [Some(85), Some(0)]);

    // The same if it has begun to end before the first look at its server.
    let mut trial = Trial::of(&[(1, 0, 1), (100, 1, 10), (101, 100, 10), (200, 1, 10)]);
    trial.cpu(0.0, 200);
    trial.processes().insert(101, (100, Err(Missing::Ended)));
    let shares = [0.0, 1.0, 1.0].map(|seconds| trial.cpu(seconds, 100));
    assert_eq!(shares, [None, None, Some(0)]);
}

/// The system does not tell the time of one that is long in ending, nor on macOS that of an ended
/// one of another user. Its server gets it all the same when it waits for that one at last.
#[test]
fn whoever_stays_after_its_end_brings_no_past_along() {
    const PAST: Duration = Duration::from_secs(60);
    // Nobody ever told its time, or it has got that of its own child since, and is told again.
    for (is_hidden, is_told_again) in [(true, false), (false, false), (false, true)] {
        let mut trial = Trial::of(&[(1, 0, 1), (100, 1, 10), (101, 100, 10), (102, 101, 10)]);
        trial.usage(102).time = PAST;
        if is_hidden {
            trial.processes().insert(101, (100, Err(Missing::Hidden)));
        }
        trial.cpu(0.0, 100);
        trial.end(102);
        trial.processes().insert(101, (100, Err(Missing::Ended)));
        // Jobs that come and go keep one core busy. The last look asks for the parents again.
        let shares = [3.0, 3.0, IDENTITY_TTL.as_secs_f64()].map(|seconds| {
            trial.usage(100).left_by_children += Duration::from_secs_f64(seconds);
            trial.cpu(seconds, 100)
        });
        assert_eq!(shares[2], Some(100));

        if is_told_again {
            let usage = Usage {
                time: PAST,
                ..Usage::default()
            };
            trial.processes().insert(101, (100, Ok(usage)));
        } else {
            trial.end(101);
            trial.usage(100).left_by_children += PAST;
        }
        let shares = [3.0; 3].map(|seconds| {
            trial.work(100, seconds);
            trial.cpu(seconds, 100)
        });
        assert_eq!(shares, [Some(100); 3], "{is_hidden}, {is_told_again}");
    }
}
