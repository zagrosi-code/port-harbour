//! How busy the processes of a server keep the processor.

use std::collections::{HashMap, VecDeque};
use std::time::{Duration, Instant};

use super::table::Usage;

/// Processor time is the mean of this long, or of the time between two looks if that is longer.
const WINDOW: Duration = Duration::from_secs(5);
/// Two looks that are closer than about a second say too little.
const APART: Duration = Duration::from_millis(900);
/// What a parent got from a child can seem a little less than what that had, since each system counts
/// in units of its own.
const ROUNDING: Duration = Duration::from_millis(20);

/// What each process took, or nothing for one that has ended and does not go. Nobody tells how much
/// is old of what it will leave to its parent.
type Usages = HashMap<u32, Option<Usage>>;

#[derive(Default)]
pub struct Work {
    /// The processor time that they had together from the first look on.
    pub total: Duration,
    /// How much that was at each look within the window.
    looks: VecDeque<(Instant, Duration)>,
    /// As of the last look.
    last: Usages,
}

impl Work {
    pub fn last_look(&self) -> Option<Instant> {
        self.looks.back().map(|(at, _)| *at)
    }

    /// `since` tells when a process was on the system's list for the first time, if it is still there.
    pub fn add(&mut self, now: Instant, usages: Usages, since: impl Fn(u32) -> Option<Instant>) {
        if let Some(last_look) = self.last_look() {
            self.total += spent(&self.last, &usages, since, last_look);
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

/// The time that they had between the last look and the one after it.
fn spent(
    before: &Usages,
    after: &Usages,
    since: impl Fn(u32) -> Option<Instant>,
    last_look: Instant,
) -> Duration {
    let mut own = Duration::ZERO;
    let mut left = Duration::ZERO;
    let was_there = |pid| since(pid).is_some_and(|since| since <= last_look);
    for (pid, usage) in after {
        let Some(usage) = usage else { continue };
        let start = match before.get(pid).copied().flatten() {
            Some(before) if goes_on(&before, usage) => before,
            // Until now, its work was not that of this server.
            None if was_there(*pid) => *usage,
            _ => Usage::default(),
        };
        own += usage.time - start.time;
        left += usage.left_by_children - start.left_by_children;
    }
    let has_ended = |(pid, before): &(&u32, &Option<Usage>)| match (before, after.get(pid)) {
        (Some(before), Some(Some(after))) => !goes_on(before, after),
        // Whoever is still there, but not with this server, has left it nothing.
        (_, None) => since(**pid).is_none(),
        _ => false,
    };
    let ended = before.iter().filter(has_ended).map(|(_, before)| *before);
    // Of what one left that was long in ending, nobody knows how much is new.
    let Some(ended) = ended.collect::<Option<Vec<_>>>() else {
        return own;
    };
    // Whoever has ended has left its time to its parent, with the part that was known before. What
    // does not fit in is with nobody here, since its parent had ended before it.
    let known: Duration = ended
        .iter()
        .map(|before| before.time + before.left_by_children)
        .filter(|known| *known <= left + ROUNDING)
        .sum();
    own + left.saturating_sub(known)
}

/// Time never goes back, so with less of it this is another process with the same number.
fn goes_on(before: &Usage, after: &Usage) -> bool {
    after.time >= before.time && after.left_by_children >= before.left_by_children
}
