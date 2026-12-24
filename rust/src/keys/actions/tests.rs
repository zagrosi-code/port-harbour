//! What each key gets to work with, or why it does nothing.

use std::process::Command;

use super::*;
use crate::conn::sample::listener;
use crate::conn::Conn;
use crate::desktop::tests::with_opener;
use crate::forward::Forward;
use crate::keys::handle_key;
use crossterm::event::KeyCode;

/// What `action` would do with the first row of `conns`.
fn outcome(conns: Vec<Conn>, action: LineAction) -> String {
    let mut app = App::new();
    app.conns = conns;
    app.starts.insert(7, 1);
    app.apply_filter_and_sort();
    describe(prepare(&app, action))
}

fn describe(outcome: Result<Deed, String>) -> String {
    match outcome {
        Ok(Deed::Fold) => "fold".into(),
        Ok(Deed::Open(sight)) => format!("open {sight}"),
        Ok(Deed::Copy(name, text)) => format!("copy {text} as {name}"),
        Ok(Deed::Stop(target)) => format!("stop {target}"),
        Err(reason) => reason,
    }
}

fn web() -> Conn {
    let mut c = listener(3000, Some("/work/shop"), "storefront", "Next.js");
    (c.pid, c.local) = (Some(7), "*:3000".into());
    c
}

#[test]
fn a_web_server_can_do_it_all() {
    for (action, expected) in [
        (LineAction::Fold, "fold"),
        (LineAction::OpenPage, "open http://localhost:3000"),
        (
            LineAction::CopyAddress,
            "copy localhost:3000 as localhost:3000",
        ),
        (LineAction::OpenFolder, "open /work/shop"),
        (LineAction::Stop, "stop node (PID 7)"),
        (LineAction::CopyPid, "copy 7 as PID 7"),
    ] {
        assert_eq!(outcome(vec![web()], action), expected);
    }
}

#[test]
fn what_cannot_work_says_why() {
    let unknown = listener(61234, None, "", "");
    let mut nameless = web();
    nameless.identity.project_root = None;
    let mut unread = web();
    unread.pid = Some(8);
    let mut udp = web();
    udp.proto = "UDP";
    let mut connection = web();
    connection.state = "ESTABLISHED".into();
    let mut forward = web();
    forward.forward = Some(Forward {
        kind: "ssh",
        target_port: None,
    });
    let mut engine = web();
    engine.container_engine = Some("docker");
    let mut database = web();
    database.identity.framework = Some("PostgreSQL");
    for (row, action, reason) in [
        (&database, LineAction::OpenPage, "PostgreSQL serves no page"),
        (
            &udp,
            LineAction::OpenPage,
            "Only a TCP listener serves pages",
        ),
        (
            &connection,
            LineAction::OpenPage,
            "Only a TCP listener serves pages",
        ),
        (
            &unknown,
            LineAction::OpenFolder,
            "The project folder of this row is not known",
        ),
        (
            &nameless,
            LineAction::OpenFolder,
            "The project folder of this row is not known",
        ),
        (&unknown, LineAction::CopyPid, stop::UNKNOWN),
        (&unknown, LineAction::Stop, stop::UNKNOWN),
        (&unread, LineAction::Stop, stop::UNKNOWN),
        (&forward, LineAction::Stop, crate::terminate::FORWARD_NOTICE),
        (
            &engine,
            LineAction::Stop,
            crate::terminate::CONTAINER_NOTICE,
        ),
    ] {
        assert_eq!(outcome(vec![row.clone()], action), reason);
    }
    for action in [
        LineAction::Fold,
        LineAction::OpenPage,
        LineAction::OpenFolder,
    ] {
        assert_eq!(outcome(Vec::new(), action), "Nothing is selected");
    }
}

#[test]
fn a_folded_project_has_only_its_folder() {
    let mut app = App::new();
    app.conns = vec![web()];
    app.apply_filter_and_sort();
    app.toggle_fold();
    let unfold = "Unfold the project first, with Space";
    for (action, expected) in [
        (LineAction::Fold, "fold"),
        (LineAction::OpenPage, unfold),
        (LineAction::CopyAddress, unfold),
        (LineAction::OpenFolder, "open /work/shop"),
        (LineAction::Stop, unfold),
        (LineAction::CopyPid, unfold),
    ] {
        assert_eq!(describe(prepare(&app, action)), expected);
    }
    app.sort_key = SortKey::Port;
    app.apply_filter_and_sort();
    let reason = "Only the order by project has something to fold. s changes the order";
    assert_eq!(describe(prepare(&app, LineAction::Fold)), reason);
}

#[test]
fn nothing_happens_to_a_row_that_the_window_does_not_show() {
    let mut app = App::new();
    app.conns = vec![web()];
    app.apply_filter_and_sort();
    for (height, filter, expected) in [
        (5, "", "open http://localhost:3000"),
        (4, "", "This window is too small to show what is selected"),
        (8, "shop", "open http://localhost:3000"),
        (
            7,
            "shop",
            "This window is too small to show what is selected",
        ),
    ] {
        app.window.height = height;
        app.filter = filter.into();
        app.apply_filter_and_sort();
        assert_eq!(describe(prepare(&app, LineAction::OpenPage)), expected);
    }
}

/// The keys start the program of the desktop, and the notice tells it.
#[test]
fn keys_open_the_page_and_the_folder() {
    let mut app = App::new();
    let mut c = web();
    c.identity.project_root = Some(std::env::temp_dir());
    app.conns = vec![c];
    app.apply_filter_and_sort();
    app.desktop = with_opener(|_| Command::new("portharbour-has-no-such-program"));
    let folder = crate::app::plain_path(&std::env::temp_dir());
    for (key, sight) in [('o', "http://localhost:3000"), ('f', &folder)] {
        handle_key(&mut app, KeyCode::Char(key).into());
        assert_eq!(app.toast.take().unwrap().0, format!("Opening {sight}"));
    }
}
