//! Scans on a thread of their own, so that no key waits for one.

use std::collections::HashMap;
use std::io;
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::sync::mpsc::{channel, Receiver, Sender, TryRecvError};
use std::thread;
use std::time::{Duration, Instant};

use anyhow::{anyhow, Result};

use crate::app::App;
use crate::scan::{Conn, Scanner};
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
}

impl Scan {
    pub fn take(scanner: &mut Scanner, listening_only: bool) -> Result<Self> {
        let started = Instant::now();
        let Snapshot { ts, conns, .. } = Snapshot::take(scanner, listening_only)?;
        let starts = conns.iter().filter_map(|c| {
            let pid = c.pid?;
            Some((pid, scanner.observed_process_start(pid, &c.process)?))
        });
        Ok(Self {
            ts,
            starts: starts.collect(),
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

#[cfg(test)]
mod tests {
    use std::sync::{Arc, Mutex};

    use crossterm::event::KeyCode;

    use super::*;
    use crate::keys::handle_key;
    use crate::scan::sample::listener;

    /// A view whose scans end when the test says so.
    struct Bench {
        app: App,
        scans: Scans,
        orders: Receiver<bool>,
        results: Sender<Result<Scan>>,
    }

    impl Bench {
        fn new() -> Self {
            let (order, orders) = channel();
            let (results, result) = channel();
            let result = Arc::new(Mutex::new(result));
            let scanner = move || {
                let (order, result) = (order.clone(), Arc::clone(&result));
                move |listening_only| {
                    order.send(listening_only).unwrap();
                    result.lock().unwrap().recv().unwrap()
                }
            };
            let mut app = App::new();
            app.interval_ms = 0;
            let scans = Scans::start(scanner).unwrap();
            let mut bench = Self {
                app,
                scans,
                orders,
                results,
            };
            bench.scans.step(&mut bench.app);
            bench
        }

        fn press(&mut self, key: char) {
            handle_key(&mut self.app, KeyCode::Char(key).into());
            self.scans.step(&mut self.app);
        }

        /// The scope of the scan that runs, which must be the only one.
        fn scope(&self) -> bool {
            let scope = self.orders.recv().unwrap();
            assert!(self.orders.try_recv().is_err());
            scope
        }

        /// Lets the running scan find a listener on `port`. Returns the ports on the list.
        fn find(&mut self, port: u16) -> Vec<u16> {
            let since = self.app.running.as_ref().unwrap().since;
            let scan = Scan {
                conns: vec![listener(port, None, "", "")],
                ..Scan::default()
            };
            self.results.send(Ok(scan)).unwrap();
            while self.app.running.as_ref().is_some_and(|r| r.since == since) {
                self.scans.step(&mut self.app);
            }
            self.app.conns.iter().map(|c| c.port).collect()
        }
    }

    #[test]
    fn a_pause_holds_the_list_still_until_someone_asks() {
        let mut bench = Bench::new();
        // There is nothing to hold still before the first scan.
        bench.press('p');
        assert!(bench.scope());
        assert_eq!(bench.find(1), [1]);
        assert!(bench.app.running.is_none());
        assert_eq!(bench.scans.wait(&bench.app), Duration::MAX);

        bench.press('r');
        assert!(bench.scope());
        assert_eq!(bench.find(2), [2]);
        assert!(bench.app.running.is_none());

        bench.press('p');
        assert!(bench.scope());
        assert_eq!(bench.find(3), [3]);
        // This one began by itself and ends after the pause.
        assert!(bench.scope());
        bench.press('p');
        assert_eq!(bench.find(4), [3]);
        assert!(bench.app.running.is_none());
    }

    #[test]
    fn a_change_of_scope_drops_the_scan_of_the_old_one() {
        let mut bench = Bench::new();
        assert!(bench.scope());
        bench.press('p');
        bench.press('a');
        assert!(bench.find(1).is_empty());
        assert!(!bench.scope());
        assert_eq!(bench.find(2), [2]);
        assert!(bench.app.running.is_none());
    }

    #[test]
    fn wishes_during_a_scan_become_one_more() {
        let mut bench = Bench::new();
        bench.press('p');
        for _ in 0..5 {
            bench.press('r');
        }
        assert!(bench.scope());
        assert_eq!(bench.find(1), [1]);
        assert!(bench.scope());
        assert_eq!(bench.find(2), [2]);
        assert!(bench.app.running.is_none());
    }
}
