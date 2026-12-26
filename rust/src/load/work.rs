//! How busy the processes of a server keep the processor.

use std::collections::{HashMap, VecDeque};
use std::time::{Duration, Instant};

use super::table::Usage;

/// Processor time is the mean of this long, or of the time between two looks if that is longer.
const WINDOW: Duration = Duration::from_secs(5);
/// Two looks that are closer than about a second say too little.
const APART: Duration = Duration::from_millis(900);

/// The processor time that they had together from the first look on, and at each look within the
/// window.
#[derive(Default)]
pub struct Work {
    total: Duration,
    looks: VecDeque<(Instant, Duration)>,
    /// What each process took at the last look.
    last: HashMap<u32, Usage>,
}

impl Work {
    pub fn add(&mut self, now: Instant, usages: HashMap<u32, Usage>) {
        if !self.looks.is_empty() {
            self.total += spent(&self.last, &usages);
        }
        self.last = usages;
        self.looks.push_back((now, self.total));
        while self.looks.get(1).is_some_and(|(at, _)| now - *at >= WINDOW) {
            self.looks.pop_front();
        }
    }

    /// How many cores they kept busy.
    pub fn cores(&self) -> Option<f64> {
        let ((start, before), (end, after)) = (self.looks.front()?, self.looks.back()?);
        let between = *end - *start;
        (between >= APART).then(|| (*after - *before).as_secs_f64() / between.as_secs_f64())
    }
}

/// The time that they had between two looks. Whoever is new had all of its time since the first
/// one. Whoever has ended has left its time to its parent, with the part that was known before.
fn spent(before: &HashMap<u32, Usage>, after: &HashMap<u32, Usage>) -> Duration {
    let mut own: Duration = after.values().map(|usage| usage.time).sum();
    let mut left: Duration = after.values().map(|usage| usage.left_by_children).sum();
    let mut known = Duration::ZERO;
    for (pid, before) in before {
        // Time never goes back, so with less of it this is another process with the same number.
        let goes_on = |after: &Usage| after.time >= before.time;
        if after.get(pid).is_some_and(goes_on) {
            own = own.saturating_sub(before.time);
            left = left.saturating_sub(before.left_by_children);
        } else {
            known += before.time + before.left_by_children;
        }
    }
    own + left.saturating_sub(known)
}
