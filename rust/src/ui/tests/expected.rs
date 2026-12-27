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

/// The lines between the one that starts with the live state and the one that starts with `below`.
fn band<'a>(drawn: &'a [String], below: &str) -> &'a [String] {
    let find = |start| drawn.iter().position(|line| line.starts_with(start));
    &drawn[find(" ◢ LIVE").unwrap() + 1..find(below).unwrap()]
}

#[test]
fn expected_ports_without_their_server_stand_above_the_list() {
    let mut app = harbour();
    app.expected.ports = some_missing();
    // Who has a port comes before what nobody has.
    let expected = [
        "   ■ 5432  Database  Taken by PostgreSQL · blog",
        "   ○ 80    Page      Nothing listens",
        "   ○ 4000            Nothing listens",
        "     8000  API       Vite · shop listens",
    ];
    for width in [80, 100, 111, 119, 160] {
        let drawn = text(&screen(&mut app, width, 24));
        let bar = " ◢ LIVE 1000ms  expected=1/5, 1 may be  scope=LISTEN  sort=project ▲  rows=7";
        // The time of the last scan comes last, and gives way first.
        let scan = if width == 80 { "" } else { "  scan   42ms" };
        assert_eq!(drawn[0], format!("{bar}{scan}"));
        assert_eq!(band(&drawn, "┌ Ports ─"), expected, "{width}");
    }
    let high = text(&screen(&mut app, 80, 50));
    assert_eq!(band(&high, "┌ Now ─"), expected, "above the totals");
    app.filter = "node".into();
    let filtered = text(&screen(&mut app, 80, 24));
    // The list keeps most of the window. The one that claims nothing takes no room from
    // those that call, and says so without a word.
    assert_eq!(filtered[1..4], expected[..3]);
    assert!(filtered[4].starts_with("┌ Filter ─"), "{}", filtered[4]);
    app.filter.clear();

    app.expected.ports.retain(|port| port.state == State::Up);
    let drawn = text(&screen(&mut app, 80, 24));
    assert!(drawn[0].contains("  expected=1/1  "), "{}", drawn[0]);
    assert!(band(&drawn, "┌ Ports ─").is_empty());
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
        assert!(drawn.iter().any(|line| line.starts_with("│▶ ")), "{size}");
        let list = layout::areas(Rect::new(0, 0, width, height), &app).list;
        assert!(usize::from(list.height) >= 2 * lines.len(), "{size}");
        for (i, line) in lines.iter().enumerate() {
            let start = format!("   ○ {}  Web app  Nothing listens", 3000 + i);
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
    for width in 14..=130 {
        // Where "may be" has no room, the number of those that are surely up stays.
        let count = if width < 38 {
            "expected=1/5"
        } else {
            "expected=1/5, 1 may be"
        };
        let words = [
            "◢ LIVE 1000ms",
            count,
            "scope=LISTEN",
            "sort=project ▲",
            "rows=7",
            "scan   42ms",
        ];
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
        drawn[0].contains("open files  expected=1/5, 1 may be"),
        "{}",
        drawn[0]
    );
}

#[test]
fn a_scan_that_hangs_comes_before_all_that_it_leaves_old() {
    let mut app = harbour();
    app.expected.ports = some_missing();
    app.running = Some(Running::since(Instant::now() - Duration::from_secs(10)));
    let rest = "expected=1/5, 1 may be  scope=LISTEN  sort=project ▲  rows=7  scan   42ms";
    let drawn = text(&screen(&mut app, 120, 24));
    assert_eq!(drawn[0], format!(" ◢ scanning 10s {rest}"));
    let narrow = text(&screen(&mut app, 20, 24));
    assert_eq!(narrow[0], " ◢ scanning 10s");
    // One that has only begun is not worth a word.
    app.running = Some(Running::since(Instant::now()));
    let drawn = text(&screen(&mut app, 120, 24));
    assert_eq!(drawn[0], format!(" ◢ LIVE 1000ms  {rest}"));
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
    assert_eq!(bar(up(), None), told("expected=1/1", p::OK));
    assert_eq!(bar(up(), fault), told("expected=1/1?", p::WARN));
    assert_eq!(bar(vec![], fault), told("expected=?", p::WARN));
    assert_eq!(bar(vec![], None).0, "scope=LISTEN");
}

/// Of a server of which nobody can tell whose it is, the view claims nothing, as the panel does.
#[test]
fn a_server_of_which_nobody_can_tell_may_be_the_expected_one() {
    let mut app = harbour();
    app.expected.ports = vec![
        port(3000, "Web app", State::Unclear),
        port(5432, "Database", State::Up),
    ];
    let drawn = screen(&mut app, 100, 24);
    let lines = text(&drawn);
    assert!(
        lines[0].contains("  expected=1/2, 1 may be  "),
        "{}",
        lines[0]
    );
    // Neither all well nor a call: no lamp, and the color of any other fact.
    assert_eq!(lines[1], "     3000  Web app  Vite · shop listens");
    assert_eq!(drawn[(25, 0)].fg, p::TEXT);
    assert!(lines[2].starts_with("┌ Ports ─"), "{}", lines[2]);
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
