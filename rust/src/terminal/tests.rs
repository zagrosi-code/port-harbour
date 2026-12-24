//! The running view, on a screen in memory and with scans of the test's making.

use std::panic::resume_unwind;
use std::process::Command;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;

use anyhow::bail;
use crossterm::event::{KeyCode, KeyEvent, KeyModifiers};
use ratatui::backend::TestBackend;

use super::*;
use crate::desktop::tests::with_opener;
use crate::scan::sample::listener;
use crate::ui::tests::text;

/// Runs the view with `scan`, which gets the number of the scan, until it quits. After
/// every picture, `hand` presses a key at once or waits. `\u{3}` is Ctrl+C, and a dot is a
/// person's pause before the next key.
fn view(
    mut app: App,
    scan: impl Fn(usize) -> Result<Scan> + Clone + Send + 'static,
    mut hand: impl FnMut(&str) -> Option<char>,
) -> App {
    let count = Arc::new(AtomicUsize::new(0));
    let mut scans = Scans::start(move || {
        let (count, scan) = (Arc::clone(&count), scan.clone());
        move |_| scan(count.fetch_add(1, Ordering::Relaxed))
    })
    .unwrap();
    app.interval_ms = 10;
    app.parts = [Show::Never; 3];
    let mut terminal = Terminal::new(TestBackend::new(80, 24)).unwrap();
    let started = Instant::now();
    event_loop(&mut terminal, &mut app, &mut scans, |screen, wait| {
        let picture = text(screen.buffer()).join("\n");
        assert!(started.elapsed().as_secs() < 30, "stuck at\n{picture}");
        // On Windows, crossterm finds a Shift key first, which is none for the view. It
        // looks further only for as long as it may wait.
        if wait.is_zero() {
            return Ok((wait, None));
        }
        let Some(key) = hand(&picture) else {
            assert!(wait.as_secs() < 30, "nothing will change\n{picture}");
            thread::sleep(wait);
            return Ok((wait, None));
        };
        let mut quiet = Duration::ZERO;
        let mut k: KeyEvent = KeyCode::Char(key).into();
        if key == '.' {
            quiet = wait.min(Duration::from_millis(50));
            // Windows tells when a key is let go.
            k.kind = KeyEventKind::Release;
        } else if key == '\u{3}' {
            k = KeyEvent::new(KeyCode::Char('c'), KeyModifiers::CONTROL);
        }
        Ok((quiet, Some(Event::Key(k))))
    })
    .unwrap();
    app
}

fn found(port: u16) -> Scan {
    Scan {
        conns: vec![listener(port, None, "", "")],
        ..Scan::default()
    }
}

#[test]
fn a_key_changes_the_picture_within_100_ms_while_a_scan_takes_a_second() {
    let slow = |_| {
        thread::sleep(Duration::from_secs(1));
        Ok(found(3000))
    };
    let mut answers = Vec::new();
    let mut pressed: Option<(Instant, String)> = None;
    let app = view(App::new(), slow, |picture| {
        if let Some((at, before)) = pressed.take() {
            answers.push(at.elapsed());
            assert_ne!(picture, before);
        }
        if answers.len() == 5 {
            return Some('q');
        }
        pressed = Some((Instant::now(), picture.into()));
        Some('p')
    });
    assert_eq!(
        app.tick, 0,
        "all of this has to happen during the first scan"
    );
    // One key may fall into a moment in which this computer is busy.
    answers.sort();
    assert!(answers[2] < Duration::from_millis(100), "{answers:?}");
}

#[test]
fn a_scan_that_never_ends_stops_neither_keys_nor_quitting() {
    let scans = Arc::new(AtomicUsize::new(0));
    let started = Arc::clone(&scans);
    let endless = move |_| -> Result<Scan> {
        started.fetch_add(1, Ordering::Relaxed);
        loop {
            thread::park();
        }
    };
    let mut keys = "rrarr?".chars();
    let mut pictures = Vec::new();
    view(App::new(), endless, |picture| {
        pictures.push(picture.to_owned());
        if scans.load(Ordering::Relaxed) == 0 {
            return None;
        }
        // The first of these closes help, the second the view.
        keys.next().or(Some('q'))
    });
    assert_eq!(scans.load(Ordering::Relaxed), 1, "scans pile up");
    let last = pictures.pop().unwrap();
    assert!(
        last.contains("scope=ALL") && last.contains("scanning"),
        "{last}"
    );
}

#[test]
fn a_failed_scan_leaves_the_list_and_says_why() {
    let failing = |number| match number {
        0 => Ok(found(3000)),
        _ => bail!("no more files"),
    };
    let app = view(App::new(), failing, |picture| {
        picture.contains("scan failed: no more files").then(|| {
            assert!(picture.contains("3000"), "{picture}");
            'q'
        })
    });
    assert!(app.toast.is_none());
}

#[test]
fn a_scanner_that_breaks_down_is_replaced() {
    let breaking = |number| match number {
        // These print nothing, unlike `panic!`.
        0 => resume_unwind(Box::new("no such row")),
        1 => resume_unwind(Box::new(String::from("no row 7"))),
        2 => resume_unwind(Box::new(7)),
        _ => Ok(found(3000)),
    };
    let mut pictures = String::new();
    view(App::new(), breaking, |picture| {
        pictures += picture;
        let is_back = picture.contains("3000") && !picture.contains("scan failed");
        is_back.then_some('q')
    });
    for reason in ["no such row  ", "no row 7  ", "unknown reason  "] {
        let told = format!("scan failed: the scanner broke down: {reason}");
        assert!(pictures.contains(&told), "{told}");
    }
}

/// Runs itself in another process, because all tests share the hook for panics.
#[test]
fn only_a_panic_of_the_view_gives_the_screen_back() {
    const NAME: &str = "terminal::tests::only_a_panic_of_the_view_gives_the_screen_back";
    if std::env::var_os("PORTHARBOUR_PANICS").is_some() {
        take_screen(|| panic::set_hook(Box::new(|info| println!("<screen back: {info}>"))));
        thread::spawn(|| panic!("a scan")).join().unwrap_err();
        println!("<still drawing>");
        panic!("the view");
    }
    let child = Command::new(std::env::current_exe().unwrap())
        .args(["--exact", NAME, "--nocapture"])
        .env("PORTHARBOUR_PANICS", "1")
        .output()
        .unwrap();
    let said = String::from_utf8_lossy(&child.stdout);
    let (before, after) = said.split_once("<still drawing>").expect(&said);
    assert!(!before.contains("screen back"), "{said}");
    assert!(
        after.contains("screen back") && after.contains("the view"),
        "{said}"
    );
}

#[test]
fn a_page_that_does_not_open_is_told_even_while_paused() {
    let mut app = App::new();
    app.conns = vec![listener(3000, None, "", "")];
    app.apply_filter_and_sort();
    (app.paused, app.scan_at) = (true, None);
    app.desktop = with_opener(|_| Command::new("portharbour-has-no-such-program"));
    let mut keys = "o".chars();
    let started = Instant::now();
    let app = view(
        app,
        |_| Ok(found(3000)),
        |picture| {
            let is_told = picture.contains("This needs portharbour-has-no-such-program");
            keys.next().or(is_told.then_some('q'))
        },
    );
    assert!(app.running.is_none(), "nobody asked for a scan");
    // The first notice would hide a late one.
    assert!(started.elapsed() < Duration::from_secs(3));
}

/// Presses `keys` in a view where `k` asks. At a blank, nothing comes until the view does
/// something by itself. Returns what was seen, and the view.
fn ask(keys: &str) -> (String, App) {
    let mut app = App::new();
    let mut c = listener(3000, None, "", "");
    // No system gives a process this number, so a failure of this test stops nothing.
    let nobody = i32::MAX as u32;
    c.pid = Some(nobody);
    app.starts.insert(nobody, 1);
    app.conns = vec![c];
    app.apply_filter_and_sort();
    (app.paused, app.scan_at) = (true, None);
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
    assert!(pictures.contains("KILL PROCESS"), "{pictures}");
    (pictures, app)
}

/// Without a sign for pasted text, its letters come as keys. Some may stay with the
/// terminal until the next key is pressed.
#[test]
fn only_a_key_that_comes_alone_answers_the_question() {
    for (keys, is_answer) in [
        ("k.y q", true),
        ("k..y..q", true),
        ("ky..n.q", false),
        ("k.yes..n.q", false),
        ("k.my..n.q", false),
        ("k.yn..n.q", false),
        ("k.ny..n.q", false),
    ] {
        let (pictures, app) = ask(keys);
        assert_eq!(pictures.contains("kill failed"), is_answer, "{keys}");
        assert!(app.confirm_kill.is_none());
    }
}

#[test]
fn ctrl_c_quits_also_among_other_keys() {
    for keys in ["k\u{3}", "k.y\u{3}", "k.yes\u{3}"] {
        let (pictures, app) = ask(keys);
        assert!(app.confirm_kill.is_none() && !pictures.contains("kill failed"));
    }
}
