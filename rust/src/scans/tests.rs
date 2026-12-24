//! When scans start, and what becomes of late ones.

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
