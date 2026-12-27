//! What answers the stop question in the running view.

use super::*;
use crate::conn::Conn;

/// No system gives a process this number, so a failure of these tests stops nothing.
const NOBODY: u32 = i32::MAX as u32;

/// The only row, at the start and when the view looks anew before the signal.
fn row() -> Conn {
    let mut c = listener(3000, None, "", "");
    c.pid = Some(NOBODY);
    c
}

/// Presses `keys` in a view where `k` asks. At a blank, nothing comes until the view does
/// something by itself. Returns what was seen, and the view.
fn ask(keys: &str) -> (String, App) {
    let mut app = App::new();
    app.starts.insert(NOBODY, 1);
    app.conns = vec![row()];
    app.look = || Ok(vec![row()]);
    app.apply_filter_and_sort();
    (app.paused, app.scan_at) = (true, None);
    app.desktop.no_clipboard = Some("None for tests");
    let mut keys = keys.chars();
    let mut pictures = String::new();
    let app = view(
        app,
        |_| Ok(found(3000)),
        |picture| {
            pictures += picture;
            keys.next().filter(|&key| key != ' ')
        },
    );
    assert!(pictures.contains("Kill process"), "{pictures}");
    (pictures, app)
}

/// Without a sign for pasted text, its letters come as keys. Some may stay with the
/// terminal until the next key is pressed.
#[test]
fn only_a_yes_that_comes_alone_stops_a_process() {
    for (keys, is_yes) in [
        ("k.y q", true),
        ("ky..n.q", false),
        ("k.yes..n.q", false),
        ("k.y\r..n.q", false),
        ("k.\"y..n.q", false),
        ("k.y\"..n.q", false),
        // These are typed into the wrong window.
        ("mak.e.\r.q", false),
        ("link..\r..q", false),
    ] {
        let (pictures, app) = ask(keys);
        assert_eq!(pictures.contains("kill failed"), is_yes, "{keys:?}");
        assert!(app.confirm_kill.is_none());
    }
}

#[test]
fn a_no_counts_at_once() {
    // The next key is one for the list again, and copies.
    let (pictures, _) = ask("k.ny.q");
    assert!(pictures.contains("To copy by hand"), "{pictures}");
}

/// Else a later `y`, meant to copy, would say yes to a question that has been answered.
#[test]
fn a_no_counts_also_right_after_the_question() {
    for keys in ["kn..y..q", "knq..y..q", "k.yn..y..q"] {
        let (pictures, _) = ask(keys);
        assert!(!pictures.contains("kill failed"), "{keys:?}");
        assert!(pictures.contains("To copy by hand"), "{keys:?}");
    }
    // The key that asks is held, the yes comes too fast to count, or a wheel is turned.
    for keys in ["kkk..y q", "ky..y q", "k.yy..y q", "k↑..y q"] {
        let (pictures, _) = ask(keys);
        assert!(pictures.contains("kill failed"), "{keys:?}");
    }
}

#[test]
fn ctrl_c_quits_also_among_other_keys() {
    for keys in ["k\u{3}", "k.y\u{3}", "k.yes\u{3}"] {
        let (pictures, app) = ask(keys);
        assert!(app.confirm_kill.is_none() && !pictures.contains("kill failed"));
    }
}
