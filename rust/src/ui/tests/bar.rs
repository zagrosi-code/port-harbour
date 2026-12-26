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
    let mut bar = |paused, last_scan_ms, seconds: Option<u64>| {
        (app.paused, app.last_scan_ms) = (paused, last_scan_ms);
        let since = |seconds| Instant::now() - Duration::from_secs(seconds);
        app.running = seconds.map(|seconds| Running::since(since(seconds)));
        let line = text(&screen(&mut app, 120, 14)).remove(0);
        let column = |word: &str| text::width(line.split(word).next().unwrap());
        (["scope=", "scan ", "filter="].map(column), line)
    };
    let (places, _) = bar(false, 42, None);
    for (paused, last, seconds, start, scan) in [
        (false, 999, Some(0), "◢ LIVE 1000ms  ", "  scan  999ms  "),
        (false, 999, Some(1), "◢ scanning 1s  ", "  scan  999ms  "),
        (false, 1042, None, "◢ LIVE 1000ms  ", "  scan 1042ms  "),
        (false, 1042, Some(12), "◢ scanning 12s ", "  scan 1042ms  "),
        (false, 9999, Some(800), "◢ scanning 13m ", "  scan 9999ms  "),
        (true, 42, None, "◼ PAUSED       ", "  scan   42ms  "),
        (true, 42, Some(3), "◼ scanning 3s  ", "  scan   42ms  "),
    ] {
        let (now, line) = bar(paused, last, seconds);
        assert!(line.starts_with(&format!(" {start}scope=")), "{line}");
        assert!(line.contains(scan), "{line}");
        assert_eq!(now, places, "{line}");
    }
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
