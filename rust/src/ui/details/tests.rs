//! What the pane says about a line.

use super::*;
use crate::app::{App, Part, Show};
use crate::forward::Forward;
use crate::scan::sample::listener;
use crate::ui::tests::{screen, text};

/// The five lines of the pane beside a list of `conns`.
fn pane(conns: Vec<Conn>, prepare: fn(&mut App)) -> Vec<String> {
    let mut app = App::new();
    app.conns = conns;
    app.scanned_at = 7_200_000;
    app.apply_filter_and_sort();
    prepare(&mut app);
    app.parts = [Show::Never; 3];
    app.parts[Part::Details as usize] = Show::Always;
    let drawn = text(&screen(&mut app, 80, 24));
    let top = drawn.iter().position(|l| l.starts_with("╠ DETAILS ═"));
    let lines = drawn[top.expect("the pane is drawn") + 1..].iter();
    let inside = |line: &String| line.trim_matches('║').trim_end().to_owned();
    lines.take(LINES.into()).map(inside).collect()
}

#[test]
fn all_that_is_known_is_there() {
    let mut four = listener(3000, Some("/work/shop"), "storefront", "Next.js");
    (four.pid, four.clients, four.user) = (Some(4101), Some(2), "dev".into());
    (four.started_at, four.memory_bytes) = (Some(0), Some(182_400_000));
    let mut six = four.clone();
    (six.ipv6, six.local) = (true, "[::1]:3000".into());
    assert_eq!(
        pane(vec![four, six], |_| {}),
        [
            "Address  TCP46 127.0.0.1:3000, [::1]:3000",
            "Process  node, PID 4101                             User     dev",
            "Service  Next.js",
            "Age      2h               Memory   182MB            Clients  4",
            "Project  storefront in /work/shop",
        ]
    );
}

#[test]
fn what_is_not_known_is_left_out() {
    let mut c = listener(61234, None, "", "");
    c.process = "?".into();
    assert_eq!(
        pane(vec![c.clone()], |_| {}),
        ["Address  TCP 127.0.0.1:61234", "", "", "", ""]
    );
    // The rest keeps its place.
    (c.user, c.memory_bytes, c.clients) = ("dev".into(), Some(5_000), Some(0));
    c.local = "*:61234".into();
    assert_eq!(
        pane(vec![c], |_| {}),
        [
            "Address  TCP *:61234 on every address",
            "                                                    User     dev",
            "",
            "                          Memory   5KB              Clients  none",
            "",
        ]
    );
}

#[test]
fn a_service_is_recognised_usual_or_behind_a_forward() {
    let forward = |kind, target_port| Some(Forward { kind, target_port });
    for (port, framework, forward, expected) in [
        (3000, "Vite", None, "Service  Vite"),
        (5432, "", None, "Service  usually Postgres"),
        (
            8080,
            "",
            forward("ssh", Some(5432)),
            "Service  SSH forward to port 5432, usually Postgres",
        ),
        (
            8080,
            "",
            forward("kubectl", Some(61234)),
            "Service  kubectl forward to port 61234",
        ),
        (1080, "", forward("socks", None), "Service  SOCKS forward"),
    ] {
        let mut c = listener(port, None, "", framework);
        c.forward = forward;
        assert_eq!(pane(vec![c], |_| {})[2], expected);
    }
}

#[test]
fn no_other_end_of_a_connection_is_told() {
    let mut c = listener(52011, None, "", "");
    (c.state, c.remote) = ("ESTABLISHED".into(), "192.0.2.7:443".into());
    (c.pid, c.container_engine) = (Some(7), Some("docker"));
    let lines = pane(vec![c], |_| {});
    assert_eq!(lines[1], "Process  node, PID 7, part of docker");
    assert!(lines[3].ends_with("State    ESTABLISHED"), "{lines:?}");
    assert!(!lines.concat().contains("192.0.2.7"), "{lines:?}");
}

#[test]
fn a_folded_header_tells_its_folder_and_ports() {
    let ports = [8000, 3000, 3000].map(|port| listener(port, Some("/work/shop"), "", ""));
    assert_eq!(
        pane(ports.into(), App::toggle_fold),
        ["Ports    3000, 8000", "", "", "", "Project  /work/shop"]
    );
}

#[test]
fn a_package_named_like_its_folder_is_told_once() {
    let lines = pane(vec![listener(3000, Some("/work/shop"), "Shop", "")], |_| {});
    assert_eq!(lines[4], "Project  /work/shop");
}

#[test]
fn a_long_folder_loses_its_start() {
    let root = format!("/work/{}/shop", "deep/".repeat(20));
    let line = &pane(vec![listener(3000, Some(&root), "web", "")], |_| {})[4];
    assert!(line.starts_with("Project  …"), "{line}");
    assert!(line.ends_with("/deep//shop"), "{line}");
}
