//! Boxes over the list, help and the keys at the bottom.

use super::*;
use crate::keys::KEYS;

/// Finds all `parts` on the screen.
fn assert_shown(app: &mut App, (width, height): (u16, u16), parts: &[&str]) {
    let drawn = text(&screen(app, width, height)).join("\n");
    for part in parts {
        assert!(drawn.contains(part), "{part} in\n{drawn}");
    }
}

#[test]
fn prompts_and_notices_cover_the_table() {
    let mut app = harbour();
    app.confirm_kill = Some(KillTarget {
        start_time: 1,
        pid: 4101,
        name: "node".into(),
        port: 3000,
    });
    app.set_toast("copied → clipboard".into());
    let signal = if cfg!(windows) {
        "Force terminate → PID 4101 (node)"
    } else {
        "SIGTERM → PID 4101 (node)"
    };
    let question = ["┌ ⚠  Kill process ─", signal, "holding port 3000"];
    let answer = "[Y] confirm   [N/Esc] cancel";
    let notice = ["┌────────────────────┐", "│ copied → clipboard │"];
    let bar = " y confirm  n cancel  Ctrl+C quit";
    let all = [&question[..], &[answer, bar], &notice].concat();
    assert_shown(&mut app, (90, 34), &all);
    // A small window still has the question and the answers, whatever else is told.
    assert_shown(&mut app, (44, 7), &[signal, answer, " y confirm  n cancel"]);
}

#[test]
fn a_long_notice_is_wrapped_and_stays_longer() {
    let mut app = harbour();
    app.set_toast("Over SSH, this would open on the other computer: http://localhost:3000".into());
    assert_shown(
        &mut app,
        (80, 24),
        &[
            "│ Over SSH, this would open on the other computer: │",
            "│ http://localhost:3000                            │",
        ],
    );
    assert_shown(
        &mut app,
        (30, 12),
        &["│ http://localhost:3000", "│ Over SSH, this would  │"],
    );
    app.set_toast("x".repeat(150));
    assert!(app.toast_time_left().unwrap().as_secs() >= 9);
    app.set_toast("copied".into());
    assert!(app.toast_time_left().unwrap().as_secs() < 4);
}

#[test]
fn help_shows_every_key_at_80_by_24_and_scrolls_in_less() {
    let mut app = harbour();
    app.show_help = true;
    let lines = KEYS.iter().flat_map(|(_, keys)| *keys);
    let lines: Vec<_> = lines
        .map(|(_, key, does, _)| format!("  {key:<10}{does}"))
        .collect();
    let mut all: Vec<_> = lines.iter().map(String::as_str).collect();
    all.extend([
        "┌ Help ─",
        " Navigation ",
        " Signs ",
        "  ▲ ▲       connected, idle",
        "  TCP46     on IPv4 and IPv6",
        "  Localhost this computer only",
        "  Network   others, unless firewalled",
        "  Internet  anyone, by a tunnel",
        " Expected ports ",
        "  ■ ○       taken, missing",
        "  2/5       two of five are up",
        "  2/5?      fault in the setting",
    ]);
    assert_shown(&mut app, (80, 24), &all);

    // One below the other, a part at a time.
    let mut seen = String::new();
    for _ in 0..40 {
        seen += &text(&screen(&mut app, 50, 10)).join("\n");
        app.help_offset += 1;
    }
    for part in all {
        assert!(seen.contains(part), "{part}");
    }
    screen(&mut app, 50, 10);
    let lowest = app.help_offset;
    assert!((20..40).contains(&lowest), "{lowest}");
}

#[test]
fn the_bar_offers_only_keys_that_work() {
    let mut app = App::new();
    let mut web = listener(3000, Some("/work/shop"), "", "Vite");
    web.pid = Some(7);
    app.starts.insert(7, 1);
    app.conns = vec![web, listener(5432, None, "", "PostgreSQL")];
    app.apply_filter_and_sort();
    (app.desktop.obstacle, app.desktop.no_clipboard) = (None, None);
    let wide_bar = |app: &mut App, width| text(&screen(app, width, 24)).pop().unwrap();
    let bar = |app: &mut App| wide_bar(app, 80);
    let expected = " ? help  o open  c copy  f folder  k kill  y PID  Space fold  / filter  q quit";
    assert!(bar(&mut app).starts_with(expected));
    app.desktop.no_clipboard = Some("There is no clipboard");
    let expected = " ? help  o open  f folder  k kill  Space fold  / filter  q quit";
    assert!(bar(&mut app).starts_with(expected));
    app.desktop.no_clipboard = None;
    app.move_cursor(1);
    let expected = " ? help  c copy  Space fold  / filter  q quit  s sort  a scope  e network";
    assert!(bar(&mut app).starts_with(expected));
    app.move_cursor(-1);
    app.toggle_fold();
    let expected = " ? help  f folder  Space fold  / filter  q quit  s sort  a scope  e network";
    assert!(bar(&mut app).starts_with(expected));
    app.desktop.obstacle = Some("There is no desktop");
    let expected = " ? help  Space fold  / filter  q quit  s sort  a scope  e network  p pause";
    assert!(bar(&mut app).starts_with(expected));
    app.sort_key = SortKey::Port;
    app.filter = "vite".into();
    app.apply_filter_and_sort();
    let expected = " ? help  c copy  k kill  Esc clear  y PID  / filter  q quit  s sort";
    assert!(bar(&mut app).starts_with(expected));
    app.filter_mode = true;
    let expected = " Enter apply  Esc clear  Ctrl+C quit";
    // Each key comes whole or not at all.
    assert_eq!(wide_bar(&mut app, 36), expected);
    assert_eq!(wide_bar(&mut app, 35), " Enter apply  Esc clear");
}
