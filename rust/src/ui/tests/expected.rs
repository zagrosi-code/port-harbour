//! The ports that the project expects, above the list and in the bar.

use std::time::{Duration, Instant};

use ratatui::layout::Rect;

use super::*;
use crate::expected::sample::port;
use crate::expected::{Port, Report, State};
use crate::keys::handle_key;
use crate::scans::{Running, Scan};

/// A project of which two servers are up.
fn some_missing() -> Vec<Port> {
    let mut database = port(5432, "Database", State::Taken);
    database.by = Some(listener(5432, None, "blog", "PostgreSQL"));
    vec![
        port(80, "Page", State::Missing),
        port(3000, "Web app", State::Up),
        port(4000, "", State::Missing),
        database,
        port(8000, "API", State::Unclear),
    ]
}

/// The lines between the one that starts with `above` and the list.
fn band<'a>(drawn: &'a [String], above: &str) -> &'a [String] {
    let find = |start| drawn.iter().position(|line| line.starts_with(start));
    &drawn[find(above).unwrap() + 1..find("╔ PORTS ═").unwrap()]
}

#[test]
fn expected_ports_without_their_server_stand_above_the_list() {
    let mut app = harbour();
    app.expected.ports = some_missing();
    // Who has a port comes before what nobody has.
    let expected = [
        "   ● 5432  Database  Taken by PostgreSQL · blog",
        "   ◆ 80    Page      Nothing listens",
        "   ● 4000            Nothing listens",
    ];
    for width in [80, 100, 111, 119, 160] {
        let drawn = text(&screen(&mut app, width, 24));
        assert_eq!(
            drawn[0],
            " ◢ LIVE 1000ms  expected=2/5  scope=LISTEN  sort=project ▲  rows=7  scan  42ms"
        );
        assert_eq!(band(&drawn, " ◢ LIVE"), expected, "{width}");
    }
    let high = text(&screen(&mut app, 80, 50));
    assert_eq!(band(&high, "╚═"), expected, "below the totals");
    app.filter = "node".into();
    let filtered = text(&screen(&mut app, 80, 24));
    assert_eq!(filtered[1..4], expected);
    assert!(filtered[4].starts_with("╔  FILTER  ═"), "{}", filtered[4]);
    app.filter.clear();

    app.expected.ports.retain(Port::is_present);
    let drawn = text(&screen(&mut app, 80, 24));
    assert!(drawn[0].contains("  expected=2/2  "), "{}", drawn[0]);
    assert!(band(&drawn, " ◢ LIVE").is_empty());
}

#[test]
fn many_missing_expected_ports_leave_the_list_most_of_the_window() {
    let mut app = harbour();
    app.expected.ports = (3000..3050)
        .map(|number| port(number, "Web app", State::Missing))
        .collect();
    app.move_cursor(isize::MAX);
    for (width, height) in [80, 100, 111, 119, 160]
        .into_iter()
        .flat_map(|width| (7..=60).map(move |height| (width, height)))
    {
        app.parts = [[Show::IfRoom; 3], [Show::Never; 3]][usize::from(height) % 2];
        let drawn = text(&screen(&mut app, width, height));
        let state = drawn.iter().position(|line| line.contains("expected=0/50"));
        let lines = drawn.iter().filter(|line| line.contains(" listens"));
        let lines: Vec<_> = lines.collect();
        let size = format!("{width}x{height}");
        assert!(state.is_some(), "{size}");
        assert_eq!(lines.is_empty(), height < 8, "{size}");
        assert!(drawn.iter().any(|line| line.starts_with("║▶ ")), "{size}");
        let list = layout::areas(Rect::new(0, 0, width, height), &app).list;
        assert!(usize::from(list.height) >= 2 * lines.len(), "{size}");
        for (i, line) in lines.iter().enumerate() {
            let start = format!("   ● {}  Web app  Nothing listens", 3000 + i);
            let rest = line
                .strip_prefix(&start)
                .unwrap_or_else(|| panic!("{line}"));
            let more = format!("and {} more", 50 - lines.len());
            let expected = if i + 1 < lines.len() { "" } else { &more };
            assert_eq!(rest.trim_start(), expected, "{size}");
        }
    }
}

#[test]
fn the_bar_tells_how_many_expected_ports_are_there_in_whole_words() {
    let mut app = harbour();
    app.expected.ports = some_missing();
    let words = [
        "◢ LIVE 1000ms",
        "expected=2/5",
        "scope=LISTEN",
        "sort=project ▲",
        "rows=7",
        "scan  42ms",
    ];
    for width in 14..=130 {
        let drawn = text(&screen(&mut app, width, 24));
        let whole = (1..=words.len())
            .rev()
            .map(|n| format!(" {}", words[..n].join("  ")));
        let expected = whole
            .into_iter()
            .find(|bar| text::width(bar) <= width.into());
        assert_eq!(drawn[0], expected.unwrap());
    }
    app.failure = Some("the scanner broke down: no more open files".into());
    let drawn = text(&screen(&mut app, 40, 24));
    assert_eq!(drawn[0], " ◢ LIVE 1000ms  scan failed: the scanne…");
    let drawn = text(&screen(&mut app, 100, 24));
    assert!(
        drawn[0].contains("open files  expected=2/5  "),
        "{}",
        drawn[0]
    );
}

#[test]
fn a_scan_that_hangs_comes_before_all_that_it_leaves_old() {
    let mut app = harbour();
    app.expected.ports = some_missing();
    app.running = Some(Running::since(Instant::now() - Duration::from_secs(10)));
    let rest = "expected=2/5  scope=LISTEN  sort=project ▲  rows=7";
    let drawn = text(&screen(&mut app, 120, 24));
    assert_eq!(drawn[0], format!(" ◢ LIVE 1000ms  scanning 10s  {rest}"));
    let narrow = text(&screen(&mut app, 80, 24));
    assert!(narrow[0].contains("  scanning 10s  "), "{}", narrow[0]);
    // One that has only begun moves nothing.
    app.running = Some(Running::since(Instant::now()));
    let drawn = text(&screen(&mut app, 120, 24));
    assert_eq!(drawn[0], format!(" ◢ LIVE 1000ms  {rest}  scan  42ms"));
}

#[test]
fn a_fault_of_the_setting_stays_visible_in_the_bar() {
    let mut app = harbour();
    let mut bar = |ports: Vec<Port>, fault: Option<&str>| {
        app.expected.ports = ports;
        app.expected.fault = fault.map(str::to_owned);
        let drawn = screen(&mut app, 80, 24);
        let line = text(&drawn).remove(0);
        let fact = line.split("  ").nth(1).unwrap().to_owned();
        (fact, drawn[(25, 0)].fg)
    };
    let up = || vec![port(3000, "Web app", State::Up)];
    let fault = Some("\"web\" is not a port");
    let told = |fact: &str, color| (fact.to_owned(), color);
    assert_eq!(bar(up(), None), told("expected=1/1", p::NEON_GREEN));
    assert_eq!(bar(up(), fault), told("expected=1/1?", p::NEON_YELLOW));
    assert_eq!(bar(vec![], fault), told("expected=?", p::NEON_YELLOW));
    assert_eq!(bar(vec![], None).0, "scope=LISTEN");
}

#[test]
fn a_wrong_entry_among_the_expected_ports_is_told_once() {
    let mut app = harbour();
    let mut show = |fault: Option<&str>| {
        let expected = Report {
            fault: fault.map(str::to_owned),
            ports: some_missing(),
        };
        app.show(Ok(Scan {
            expected,
            ..Scan::default()
        }));
        let told = app.toast_active().map(str::to_owned);
        // The next key takes it away.
        handle_key(&mut app, crossterm::event::KeyCode::Down.into());
        assert_eq!(app.expected.ports.len(), 5);
        told
    };
    for (fault, told) in [
        (None, false),
        (Some("\"web\" is not a port"), true),
        (Some("\"web\" is not a port"), false),
        (Some("settings.json is not valid JSON"), true),
        (None, false),
        (Some("settings.json is not valid JSON"), true),
    ] {
        assert_eq!(show(fault).as_deref(), fault.filter(|_| told));
    }
}
