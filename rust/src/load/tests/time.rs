//! The processor time of a server.

use super::*;

#[test]
fn processor_time_is_the_mean_of_the_last_seconds() {
    let mut trial = Trial::of(&[(100, 1, 10)]);
    trial.work(100, 50.0);
    assert_eq!(trial.cpu(0.0, 100), None);
    // It works for three seconds, and rests from then on.
    let shares: Vec<_> = (0..10)
        .map(|second| {
            trial.work(100, if second < 3 { 1.0 } else { 0.0 });
            trial.cpu(1.0, 100).unwrap()
        })
        .collect();
    assert_eq!(shares, [100, 100, 100, 100, 100, 40, 40, 40, 0, 0]);
}

#[test]
fn looks_that_follow_each_other_fast_wait_for_a_second() {
    let mut trial = Trial::of(&[(100, 1, 10)]);
    let mut shares = Vec::new();
    for _ in 0..80 {
        shares.push(trial.cpu(0.1, 100));
        trial.work(100, 0.05);
    }
    let first = shares.iter().position(Option::is_some).unwrap();
    assert!((9..=10).contains(&first), "{first}");
    assert!(shares[first..].iter().all(|share| *share == Some(50)));
}

#[test]
fn looks_far_apart_say_what_was_between_them() {
    let mut trial = Trial::of(&[(100, 1, 10)]);
    trial.cpu(0.0, 100);
    trial.work(100, 30.0);
    assert_eq!(trial.cpu(60.0, 100), Some(50));
    assert_eq!(trial.cpu(60.0, 100), Some(0));
}

#[test]
fn work_counts_that_children_do_who_live_for_a_moment() {
    let mut trial = Trial::of(&[(1, 0, 1), (100, 1, 10), (101, 100, 10)]);
    trial.work(101, 60.0);
    trial.cpu(0.0, 100);
    for look in 1..5 {
        // One of them has come and gone since the last look, and the next one is still there.
        for (pid, seconds) in [(200, 1.0), (300, 0.5)] {
            trial.start(pid + look, 101, 5);
            trial.work(pid + look, seconds);
        }
        trial.end(200 + look);
        assert_eq!(trial.cpu(3.0, 100), Some(50), "{look}");
        trial.work(300 + look, 0.0);
        trial.end(300 + look);
    }
    // What the one between them did was counted when it did it.
    trial.end(101);
    assert_eq!(trial.cpu(3.0, 100), Some(26));
    assert_eq!(trial.cpu(3.0, 100), Some(0));
}

#[test]
fn a_child_that_goes_on_without_its_server_takes_its_time_along() {
    let mut trial = Trial::of(&[(1, 0, 1), (100, 1, 10), (101, 100, 20), (102, 101, 30)]);
    trial.work(102, 60.0);
    assert_eq!(trial.size(0.0, 100), Some((60, 3)));
    trial.end(101);
    trial.work(100, 3.0);
    let load = trial.look(3.0, &[&[100]])[0];
    assert_eq!(size(&load), Some((10, 1)));
    assert_eq!(load.unwrap().cpu_percent, Some(100));
}

/// Its time goes to nobody here, so it must not hide what another child did.
#[test]
fn a_child_that_lost_its_parent_hides_no_work_of_another_one() {
    // Once it has ended too, nobody can tell unless its time is more than what was left here.
    for (goes_on, past) in [(true, 2.0), (true, 60.0), (false, 60.0)] {
        let mut trial = Trial::of(&[
            (1, 0, 1),
            (100, 1, 10),
            (101, 100, 10),
            (102, 101, 10),
            (103, 100, 10),
        ]);
        trial.work(102, past);
        trial.cpu(0.0, 100);
        trial.work(103, 3.0);
        trial.end(103);
        trial.end(101);
        if !goes_on {
            trial.end(102);
        }
        assert_eq!(trial.cpu(3.0, 100), Some(100), "{goes_on}, {past}");
        assert_eq!(trial.cpu(6.0, 100), Some(0), "{goes_on}, {past}");
    }
}

/// Each system counts in units of its own.
#[test]
fn time_that_is_lost_by_rounding_is_no_sign_of_another_child() {
    let mut trial = Trial::of(&[(1, 0, 1), (100, 1, 10), (101, 100, 10)]);
    trial.work(101, 60.0);
    trial.cpu(0.0, 100);
    trial.end(101);
    trial.usage(100).left_by_children -= Duration::from_millis(19);
    assert_eq!(trial.cpu(3.0, 100), Some(0));
}

/// A debugger on macOS is the parent of what it looks into, for as long as it does.
#[test]
fn whoever_joins_a_server_does_not_bring_its_past_along() {
    let mut trial = Trial::of(&[(1, 0, 1), (100, 1, 10), (101, 1, 20)]);
    trial.work(101, 60.0);
    trial.cpu(0.0, 100);
    trial.processes().get_mut(&101).unwrap().0 = 100;
    let load = trial.look(IDENTITY_TTL.as_secs_f64(), &[&[100]])[0];
    assert_eq!(
        (size(&load), load.unwrap().cpu_percent),
        (Some((30, 2)), Some(0))
    );
    trial.work(101, 9.0);
    assert_eq!(trial.cpu(9.0, 100), Some(100));
}

#[test]
fn a_number_that_is_given_out_again_starts_anew() {
    let mut trial = Trial::of(&[(1, 0, 1), (100, 1, 10), (101, 100, 10)]);
    trial.work(101, 60.0);
    trial.cpu(0.0, 100);
    trial.end(101);
    trial.start(101, 100, 10);
    trial.work(101, 1.5);
    assert_eq!(trial.cpu(3.0, 100), Some(50));
}
