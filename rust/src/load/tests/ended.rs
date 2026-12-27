//! Whoever ends while its server is looked at.

use super::*;

/// By itself and by what it left to its parent, it would count twice or not at all.
#[test]
fn whoever_ends_during_a_look_counts_once() {
    // What its parent did not have yet shows at the next look.
    for (asked, expected) in [(101, [50, 26, 0, 0]), (100, [0, 26, 26, 0])] {
        let mut trial = Trial::of(&[(1, 0, 1), (100, 1, 10), (101, 100, 10), (102, 100, 10)]);
        trial.work(101, 60.0);
        trial.cpu(0.0, 100);
        trial.work(101, 1.5);
        trial.loads.table.ends = HashMap::from([(asked, vec![101])]).into();
        let shares = [3.0; 4].map(|seconds| trial.cpu(seconds, 100).unwrap());
        assert_eq!(shares, expected, "{asked}");
    }
}

/// All workers of a server can end together, as when it starts again.
#[test]
fn many_can_end_during_one_look() {
    for _ in 0..20 {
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
        trial.loads.table.ends = HashMap::from([(100, vec![101, 102, 103])]).into();
        let shares = [3.0; 4].map(|seconds| trial.cpu(seconds, 100));
        assert_eq!(shares, [Some(0); 4]);
    }
}
