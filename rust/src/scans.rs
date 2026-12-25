//! Scans on a thread of their own, so that no key waits for one.

#[cfg(test)]
mod tests;

use std::collections::HashMap;
use std::io;
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::sync::mpsc::{channel, Receiver, Sender, TryRecvError};
use std::thread;
use std::time::{Duration, Instant};

use anyhow::{anyhow, Result};

use crate::app::App;
use crate::conn::Conn;
use crate::expected::{Report, Watch};
use crate::scan::Scanner;
use crate::snapshot::Snapshot;

/// What one scan found.
#[derive(Default)]
pub struct Scan {
    /// When it ended, in Unix milliseconds.
    pub ts: u64,
    pub took: Duration,
    pub conns: Vec<Conn>,
    /// When the processes on the rows started, as this very scan saw them.
    pub starts: HashMap<u32, u64>,
    /// What the project that the view was started in expects.
    pub expected: Report,
}

impl Scan {
    pub fn take(scanner: &mut Scanner, watch: &mut Watch, listening_only: bool) -> Result<Self> {
        let started = Instant::now();
        let Snapshot { ts, conns, .. } = Snapshot::take(scanner, listening_only)?;
        let starts = conns.iter().filter_map(|c| {
            let pid = c.pid?;
            let start = scanner.processes.observed_process_start(pid, &c.process)?;
            Some((pid, start))
        });
        Ok(Self {
            ts,
            starts: starts.collect(),
            expected: watch.look(&conns),
            conns,
            took: started.elapsed(),
        })
    }
}

/// A scan that has not ended yet.
pub struct Running {
    pub since: Instant,
    /// Someone waits for it, so a pause does not hide it.
    pub asked: bool,
    listening_only: bool,
}

#[cfg(test)]
impl Running {
    /// One that nobody waits for.
    pub fn since(since: Instant) -> Self {
        Self {
            since,
            asked: false,
            listening_only: true,
        }
    }
}

/// The thread that scans. It does one scan at a time, however many are asked for.
pub struct Scans {
    orders: Sender<bool>,
    results: Receiver<Result<Scan>>,
    ended: Instant,
}

impl Scans {
    /// `scanner` makes the function that scans, and makes a new one after a panic.
    pub fn start<F>(scanner: impl Fn() -> F + Send + 'static) -> io::Result<Self>
    where
        F: FnMut(bool) -> Result<Scan>,
    {
        let (orders, inbox) = channel();
        let (outbox, results) = channel();
        let work = move || {
            let mut scan = None;
            for listening_only in inbox {
                let attempt = || scan.get_or_insert_with(&scanner)(listening_only);
                let result = catch_unwind(AssertUnwindSafe(attempt)).unwrap_or_else(|panic| {
                    scan = None;
                    let text = panic.downcast_ref::<&str>().copied();
                    let reason = text.or(panic.downcast_ref::<String>().map(String::as_str));
                    let reason = reason.unwrap_or("unknown reason");
                    Err(anyhow!("the scanner broke down: {reason}"))
                });
                if outbox.send(result).is_err() {
                    break;
                }
            }
        };
        // Nobody waits for the thread: a scan that never ends must not keep the view
        // from closing.
        thread::Builder::new().name("scan".into()).spawn(work)?;
        Ok(Self {
            orders,
            results,
            ended: Instant::now(),
        })
    }

    /// Takes over a scan that has ended, and starts the next one when it is time.
    pub fn step(&mut self, app: &mut App) {
        if let Some(running) = app.running.take() {
            match self.results.try_recv() {
                Err(TryRecvError::Empty) => app.running = Some(running),
                ended => {
                    self.ended = Instant::now();
                    // The user may have paused or changed the scope in the meantime.
                    if running.listening_only == app.listening_only
                        && (running.asked || !app.paused)
                    {
                        app.show(ended.unwrap_or_else(|_| Err(anyhow!("the scanner has stopped"))));
                    }
                }
            }
        }
        if app.running.is_some() || !self.wait(app).is_zero() {
            return;
        }
        let since = Instant::now();
        app.running = Some(Running {
            since,
            asked: app.scan_at.take_if(|at| *at <= since).is_some(),
            listening_only: app.listening_only,
        });
        // If the thread is gone, the next step finds that out and says so.
        let _ = self.orders.send(app.listening_only);
    }

    /// How long it takes until there is something to do here again.
    pub fn wait(&self, app: &App) -> Duration {
        if app.running.is_some() {
            return Duration::from_millis(50);
        }
        let interval = Duration::from_millis(app.interval_ms);
        let periodic = (!app.paused).then(|| interval.saturating_sub(self.ended.elapsed()));
        let asked = app
            .scan_at
            .map(|at| at.saturating_duration_since(Instant::now()));
        periodic
            .into_iter()
            .chain(asked)
            .min()
            .unwrap_or(Duration::MAX)
    }
}
