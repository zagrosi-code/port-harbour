//! How busy the processes of a server keep the processor.

use std::collections::{HashMap, VecDeque};
use std::mem;
use std::time::{Duration, Instant};

use super::table::Usage;

/// Processor time is the mean of this long, or of the time between two looks if that is longer.
const WINDOW: Duration = Duration::from_secs(5);
/// Two looks that are closer than about a second say too little.
const APART: Duration = Duration::from_millis(900);
/// Linux tells whole hundredths of a second, for each of the two parts of a time.
const ROUNDING: Duration = Duration::from_millis(20);

/// The processor time that they had together from the first look on, and at each look within the
/// window.
#[derive(Default)]
pub struct Work {
    total: Duration,
    looks: VecDeque<(Instant, Duration)>,
    /// What each process took when it was last asked. Whoever has ended during the last look is
    /// still here, since its time may not have been with its parent yet.
    last: HashMap<u32, Usage>,
}

impl Work {
    pub fn last_look(&self) -> Option<Instant> {
        self.looks.back().map(|(at, _)| *at)
    }

    /// Whoever has ended during this look has no usage. `since` tells when a process was on the
    /// system's list for the first time, if it is still there.
    pub fn add(
        &mut self,
        now: Instant,
        usages: HashMap<u32, Option<Usage>>,
        since: impl Fn(u32) -> Option<Instant>,
    ) {
        let last = mem::take(&mut self.last);
        if let Some(last_look) = self.last_look() {
            self.total += spent(&last, &usages, since, last_look);
        }
        let known = |(pid, usage): (u32, Option<Usage>)| {
            let usage = usage.or_else(|| last.get(&pid).copied());
            usage.map(|usage| (pid, usage))
        };
        self.last = usages.into_iter().filter_map(known).collect();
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
    before: &HashMap<u32, Usage>,
    after: &HashMap<u32, Option<Usage>>,
    since: impl Fn(u32) -> Option<Instant>,
    last_look: Instant,
) -> Duration {
    let mut own = Duration::ZERO;
    let mut left = Duration::ZERO;
    let was_there = |pid| since(pid).is_some_and(|since| since <= last_look);
    for (pid, usage) in after {
        let Some(usage) = usage else { continue };
        let start = match before.get(pid) {
            Some(before) if goes_on(before, usage) => *before,
            // Until now, its work was not that of this server.
            None if was_there(*pid) => *usage,
            _ => Usage::default(),
        };
        own += usage.time - start.time;
        left += usage.left_by_children - start.left_by_children;
    }
    let has_ended = |pid: &u32, before: &Usage| match after.get(pid) {
        Some(Some(usage)) => !goes_on(before, usage),
        Some(None) => true,
        // Whoever is still there, but not with this server, has left it nothing.
        None => since(*pid).is_none(),
    };
    let ended = before.iter().filter(|(pid, before)| has_ended(pid, before));
    // Whoever has ended has left its time to its parent, with the part that was known before. What
    // does not fit in is with nobody here: its parent had ended before it, or was asked too early.
    let known: Duration = ended
        .map(|(_, before)| before.time + before.left_by_children)
        .filter(|known| *known <= left + ROUNDING)
        .sum();
    own + left.saturating_sub(known)
}

/// Time never goes back, so with less of it this is another process with the same number.
fn goes_on(before: &Usage, after: &Usage) -> bool {
    after.time >= before.time && after.left_by_children >= before.left_by_children
}
