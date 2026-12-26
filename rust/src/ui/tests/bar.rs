//! The bar above the list.

use std::time::{Duration, Instant};

use super::*;
use crate::scans::Running;

#[test]
fn nothing_moves_when_scans_get_slow() {
    let mut app = harbour();
    app.parts = [Show::Never; 3];
    app.filter = "e".into();
    app.apply_filter_and_sort();
    let mut bar = |interval_ms, last_scan_ms, seconds: Option<u64>| {
        (app.interval_ms, app.last_scan_ms) = (interval_ms, last_scan_ms);
        let since = |seconds| Instant::now() - Duration::from_secs(seconds);
        app.running = seconds.map(|seconds| Running::since(since(seconds)));
        let line = text(&screen(&mut app, 120, 14)).remove(0);
        let column = |word: &str| text::width(line.split(word).next().unwrap());
        (["scope=", "scan ", "filter="].map(column), line)
    };
    let (places, _) = bar(1_000, 42, None);
    for (interval, last, seconds, start, scan) in [
        (1_000, 999, Some(0), "LIVE 1000ms  ", "scan  999ms  "),
        (1_000, 999, Some(1), "scanning 1s  ", "scan  999ms  "),
        (1_000, 1_042, None, "LIVE 1000ms  ", "scan 1042ms  "),
        (1_000, 1_042, Some(12), "scanning 12s ", "scan 1042ms  "),
        (9_999, 9_999, Some(800), "scanning 13m ", "scan 9999ms  "),
        // Longer times are in seconds.
        (10_000, 12_345, None, "LIVE    10s  ", "scan    12s  "),
        (300_000, 120_000, None, "LIVE   300s  ", "scan   120s  "),
        (3_600_000, 42, None, "LIVE  3600s  ", "scan   42ms  "),
    ] {
        let (now, line) = bar(interval, last, seconds);
        assert!(line.starts_with(&format!(" ◢ {start}scope=")), "{line}");
        assert!(line.contains(&format!("  {scan}")), "{line}");
        assert_eq!(now, places, "{line}");
    }
}

/// What the other scans find is not shown.
#[test]
fn a_pause_hides_all_scans_but_those_that_somebody_asked_for() {
    let mut app = harbour();
    app.paused = true;
    let mut bar = |asked| {
        let mut running = Running::since(Instant::now() - Duration::from_secs(3));
        running.asked = asked;
        app.running = Some(running);
        text(&screen(&mut app, 120, 14)).remove(0)
    };
    let line = bar(false);
    assert!(line.starts_with(" ◼ PAUSED       scope="), "{line}");
    let line = bar(true);
    assert!(line.starts_with(" ◼ scanning 3s  scope="), "{line}");
}

#[test]
fn an_arrow_points_down_where_the_largest_comes_first() {
    let mut app = harbour();
    let mut sort = |key, is_reverse| {
        (app.sort_key, app.sort_reverse) = (key, is_reverse);
        app.apply_filter_and_sort();
        let line = text(&screen(&mut app, 100, 24)).remove(0);
        let sort = line.split("sort=").nth(1).unwrap();
        sort.split("  ").next().unwrap().to_owned()
    };
    assert_eq!(sort(SortKey::Port, false), "port ▲");
    assert_eq!(sort(SortKey::Port, true), "port ▼");
    assert_eq!(sort(SortKey::Cpu, false), "cpu ▼");
    assert_eq!(sort(SortKey::Memory, false), "memory ▼");
    assert_eq!(sort(SortKey::Memory, true), "memory ▲");
}
