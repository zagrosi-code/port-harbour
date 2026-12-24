//! The running view, on a screen in memory and with scans of the test's making.

use std::panic::resume_unwind;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::Instant;

use anyhow::bail;
use crossterm::event::KeyCode;
use ratatui::backend::TestBackend;

use super::*;
use crate::scan::sample::listener;
use crate::ui::tests::text;

/// Runs the view with `scan`, which gets the number of the scan, until it quits. After
/// every picture, `hand` presses a key or waits.
fn view(
    scan: impl Fn(usize) -> Result<Scan> + Clone + Send + 'static,
    mut hand: impl FnMut(&str) -> Option<char>,
) -> App {
    let count = Arc::new(AtomicUsize::new(0));
    let mut scans = Scans::start(move || {
        let (count, scan) = (Arc::clone(&count), scan.clone());
        move |_| scan(count.fetch_add(1, Ordering::Relaxed))
    })
    .unwrap();
    let mut app = App::new();
    app.interval_ms = 10;
    (app.show_banner, app.show_stats) = (false, false);
    let mut terminal = Terminal::new(TestBackend::new(80, 24)).unwrap();
    let started = Instant::now();
    event_loop(&mut terminal, &mut app, &mut scans, |screen, wait| {
        let picture = text(screen.buffer()).join("\n");
        assert!(started.elapsed().as_secs() < 30, "stuck at\n{picture}");
        let key = hand(&picture);
        if key.is_none() {
            thread::sleep(wait.min(Duration::from_millis(5)));
        }
        Ok(key.map(|key| Event::Key(KeyCode::Char(key).into())))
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
    let app = view(slow, |picture| {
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
    view(endless, |picture| {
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
    let app = view(failing, |picture| {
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
        0 => resume_unwind(Box::new("without a message on the screen")),
        _ => Ok(found(3000)),
    };
    let mut reasons = Vec::new();
    view(breaking, |picture| {
        reasons.push(picture.contains("scan failed: the scanner broke down"));
        picture.contains("3000").then_some('q')
    });
    assert!(reasons.contains(&true) && reasons.last() == Some(&false));
}
