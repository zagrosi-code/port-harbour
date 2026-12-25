//! What keys do.

use super::*;
use crate::app::Line;
use crate::conn::sample::{listener, public};
use crate::keys::stop::tests::question;
use crate::scans::Scan;

#[test]
fn shifted_k_navigates_up_without_prompting() {
    let mut app = App::new();
    app.conns = [3000, 8000].map(|port| listener(port, None, "", "")).into();
    app.apply_filter_and_sort();
    app.move_cursor(1);
    assert_eq!(app.selected_conn().unwrap().port, 8000);
    handle_key(
        &mut app,
        KeyEvent::new(KeyCode::Char('K'), KeyModifiers::SHIFT),
    );
    assert_eq!(app.selected_conn().unwrap().port, 3000);
    assert!(app.confirm_kill.is_none() && app.toast.is_none());
}

fn press(app: &mut App, code: char, modifiers: KeyModifiers) {
    handle_key(app, KeyEvent::new(KeyCode::Char(code), modifiers));
}

#[test]
fn ctrl_c_quits_from_every_mode_and_stops_nothing() {
    for mode in ["list", "filter", "help", "question"] {
        for letter in ['c', 'C'] {
            let mut app = App::new();
            app.filter_mode = mode == "filter";
            app.show_help = mode == "help";
            app.confirm_kill = (mode == "question").then(|| question(std::process::id()));
            press(&mut app, letter, KeyModifiers::CONTROL);
            assert!(app.should_quit, "{mode}");
            assert!(app.confirm_kill.is_none(), "{mode}");
            assert!(app.toast.is_none(), "{mode}");
        }
    }
}

#[test]
fn a_filter_takes_text_and_no_control_keys() {
    let mut app = App::new();
    app.filter_mode = true;
    press(&mut app, 'a', KeyModifiers::NONE);
    press(&mut app, 'u', KeyModifiers::CONTROL);
    press(&mut app, 'B', KeyModifiers::SHIFT);
    // Windows reports the key for third characters as both.
    press(&mut app, '@', KeyModifiers::CONTROL | KeyModifiers::ALT);
    assert_eq!(app.filter, "aB@");
    assert!(!app.should_quit);
}

/// Every key press with its label in help. Help puts keys with one purpose on one line.
fn labelled_keys() -> Vec<(KeyEvent, &'static str)> {
    let named = [
        (KeyCode::Up, "↑"),
        (KeyCode::Down, "↓"),
        (KeyCode::PageUp, "PgUp"),
        (KeyCode::PageDown, "PgDn"),
        (KeyCode::Home, "Home"),
        (KeyCode::End, "End"),
        (KeyCode::Esc, "Esc"),
        (KeyCode::Char(' '), "Space"),
    ];
    let named = named.map(|(code, name)| (KeyEvent::from(code), name));
    let letters = "Kj/ocfkysSaerp+-dgb?q".split_inclusive(|_| true);
    let letters = letters.map(|name| {
        let letter = name.chars().next().unwrap();
        let shift = if letter.is_uppercase() {
            KeyModifiers::SHIFT
        } else {
            KeyModifiers::NONE
        };
        (KeyEvent::new(KeyCode::Char(letter), shift), name)
    });
    named.into_iter().chain(letters).collect()
}

#[test]
fn help_lists_every_key_with_what_it_does() {
    let lines = || KEYS.iter().flat_map(|(_, keys)| *keys);
    let names = |keys: &'static str| match keys {
        "/" => vec![keys],
        _ => keys.split('/').collect(),
    };
    let known = labelled_keys();
    for (key, name) in &known {
        let action = action(*key).expect(name);
        let line = lines().find(|(_, keys, ..)| names(keys).contains(name));
        let (actions, ..) = line.expect(name);
        assert!(actions.contains(&action), "{name}: {action:?}");
    }
    // No line names a key that this test does not know.
    for (_, keys, ..) in lines() {
        for name in names(keys) {
            assert!(known.iter().any(|(_, known)| *known == name), "{name}");
        }
    }
    // Every other key that does something does what one on a line does.
    let codes = (' '..='~')
        .map(KeyCode::Char)
        .chain([KeyCode::Tab, KeyCode::Enter]);
    for code in codes {
        for modifiers in [KeyModifiers::NONE, KeyModifiers::SHIFT, KeyModifiers::ALT] {
            if let Some(action) = action(KeyEvent::new(code, modifiers)) {
                assert!(
                    lines().any(|(actions, ..)| actions.contains(&action)),
                    "{code:?}"
                );
            }
        }
    }
}

#[test]
fn help_scrolls_and_closes() {
    let mut app = App::new();
    press(&mut app, '?', KeyModifiers::NONE);
    let mut offsets = Vec::new();
    for code in [
        KeyCode::Down,
        KeyCode::PageDown,
        KeyCode::Up,
        KeyCode::PageUp,
        KeyCode::Up,
    ] {
        handle_key(&mut app, code.into());
        offsets.push(app.help_offset);
    }
    assert_eq!(offsets, [1, 11, 10, 0, 0]);
    // Other keys do nothing behind it.
    press(&mut app, 'p', KeyModifiers::NONE);
    assert!(app.show_help && !app.paused);
    for key in ['q', '?'] {
        app.show_help = true;
        press(&mut app, key, KeyModifiers::NONE);
        assert!(!app.show_help && !app.should_quit, "{key}");
    }
}

#[test]
fn a_part_of_the_window_can_be_hidden_and_asked_for() {
    let mut app = App::new();
    let toggle = |app: &mut App, key, (width, height)| {
        app.window = ratatui::layout::Rect::new(0, 0, width, height);
        press(app, key, KeyModifiers::NONE);
        [Part::Details, Part::Totals, Part::Banner].map(|part| ui::is_drawn(app, part))
    };
    // There is no room for the stats beside the details, until someone asks.
    assert_eq!(toggle(&mut app, 'g', (80, 24)), [false, true, false]);
    assert_eq!(toggle(&mut app, 'g', (80, 24)), [true, false, false]);
    assert_eq!(toggle(&mut app, 'd', (80, 24)), [false, false, true]);
    assert_eq!(toggle(&mut app, 'b', (80, 24)), [false, false, false]);
    assert!(app.toast.is_none());
    assert_eq!(toggle(&mut app, 'd', (80, 14)), [false, false, false]);
    assert_eq!(
        app.toast.take().unwrap().0,
        "This window is too small for the details"
    );
    // The wish is kept for a larger window.
    app.window.height = 24;
    assert!(ui::is_drawn(&app, Part::Details));
}

#[test]
fn e_leaves_what_others_can_reach() {
    let mut app = App::new();
    let mut rows = [3000, 5432, 8080, 5353, 50000].map(|port| listener(port, None, "", ""));
    rows[1].local = "*:5432".into();
    rows[2].opening = public("ngrok");
    (rows[3].proto, rows[3].local) = ("UDP", "*:5353".into());
    (rows[4].state, rows[4].local) = ("ESTABLISHED".into(), "192.0.2.7:50000".into());
    app.conns = rows.into();
    let ports = |app: &mut App, key| {
        press(app, key, KeyModifiers::NONE);
        let port = |line: &Line| match line {
            Line::Header(_) => None,
            Line::Entry(entry) => Some(app.conns[entry.first].port),
        };
        app.lines.iter().filter_map(port).collect::<Vec<_>>()
    };
    let (open, all) = ([5432, 8080], [3000, 5353, 5432, 8080, 50000]);
    assert_eq!(ports(&mut app, 'e'), open);
    assert_eq!(ports(&mut app, 'e'), all);
    // The key of the other scopes leads out of this one too.
    for listening_only in [false, true] {
        assert_eq!(ports(&mut app, 'e'), open);
        assert_eq!(ports(&mut app, 'a'), all);
        assert_eq!(app.listening_only, listening_only);
    }
}

#[test]
fn a_page_that_cannot_open_says_why() {
    let mut app = App::new();
    app.conns = vec![listener(5432, None, "", "PostgreSQL")];
    app.apply_filter_and_sort();
    press(&mut app, 'o', KeyModifiers::NONE);
    assert_eq!(app.toast.unwrap().0, "PostgreSQL serves no page");
}

#[test]
fn a_filter_that_finds_nothing_leaves_the_selection() {
    let mut app = App::new();
    app.conns = [3000, 8000].map(|port| listener(port, None, "", "")).into();
    app.apply_filter_and_sort();
    app.move_cursor(1);
    for code in [
        KeyCode::Char('/'),
        KeyCode::Char('x'),
        KeyCode::Enter,
        KeyCode::Esc,
    ] {
        handle_key(&mut app, KeyEvent::from(code));
    }
    assert_eq!(app.selected_conn().unwrap().port, 8000);
}

/// The selected row can have taken the place of another one.
#[test]
fn who_acts_on_a_row_keeps_it_selected() {
    for (key, expected) in [('?', 8000), ('o', 3000)] {
        let mut app = App::new();
        let rows = [3000, 8000].map(|port| listener(port, None, "", "PostgreSQL"));
        app.conns = rows.to_vec();
        app.apply_filter_and_sort();
        app.move_cursor(1);
        for there in [&rows[..1], &rows] {
            app.show(Ok(Scan {
                conns: there.to_vec(),
                ..Scan::default()
            }));
            press(&mut app, key, KeyModifiers::NONE);
        }
        assert_eq!(app.selected_conn().unwrap().port, expected, "{key}");
    }
}

#[test]
fn pasted_text_goes_into_the_filter_and_presses_no_key() {
    let mut app = App::new();
    app.conns = vec![listener(3000, None, "", "")];
    app.apply_filter_and_sort();
    paste(&mut app, "quit\n");
    assert!(!app.should_quit && app.filter.is_empty());
    app.filter_mode = true;
    paste(&mut app, "30\r\n00\u{1b}");
    assert!(app.filter_mode && app.filter == "3000");
    assert_eq!(app.matches, 1);
}

#[test]
fn the_next_key_takes_a_notice_away() {
    let mut app = App::new();
    press(&mut app, 'o', KeyModifiers::NONE);
    assert_eq!(app.toast_active(), Some("Nothing is selected"));
    press(&mut app, 'j', KeyModifiers::NONE);
    assert!(app.toast.is_none());
}
