//! What the pane says about a line.

use super::*;
use crate::app::{App, Part, Show};
use crate::conn::sample::{listener, load, public};
use crate::forward::Forward;
use crate::reach::keep_local;
use crate::ui::tests::{screen, text};

/// The five lines of the pane beside a list of `conns`.
fn pane(conns: Vec<Conn>, prepare: fn(&mut App)) -> Vec<String> {
    pane_in(80, conns, prepare)
}

fn pane_in(width: u16, conns: Vec<Conn>, prepare: fn(&mut App)) -> Vec<String> {
    let mut app = App::new();
    app.conns = conns;
    app.scanned_at = 7_200_000;
    app.apply_filter_and_sort();
    prepare(&mut app);
    app.parts = [Show::Never; 3];
    app.parts[Part::Details as usize] = Show::Always;
    let drawn = text(&screen(&mut app, width, 24));
    let top = drawn.iter().position(|l| l.starts_with("├ Details "));
    let lines = drawn[top.expect("the pane is drawn") + 1..].iter();
    let inside = |line: &String| line.trim_matches('│').trim_end().to_owned();
    lines.take(LINES.into()).map(inside).collect()
}

#[test]
fn all_that_is_known_is_there() {
    let mut four = listener(3000, Some("/work/shop"), "storefront", "Next.js");
    (four.pid, four.clients, four.user) = (Some(4101), Some(2), "dev".into());
    (four.started_at, four.load) = (Some(0), load(480, Some(85), 5));
    let mut six = four.clone();
    (six.ipv6, six.local) = (true, "[::1]:3000".into());
    assert_eq!(
        pane(vec![four, six], |_| {}),
        [
            "Address  TCP46 127.0.0.1:3000, [::1]:3000           Reach    Localhost",
            "Process  node, PID 4101, with 4 others              User     dev",
            "Service  Next.js",
            "Running  2h, 480MB, 85% of one core                 Clients  4",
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
        [
            "Address  TCP 127.0.0.1:61234                        Reach    Localhost",
            "",
            "",
            "",
            "",
        ]
    );
    // The rest keeps its place.
    (c.user, c.load, c.clients) = ("dev".into(), load(5, None, 2), Some(0));
    c.local = "*:61234".into();
    assert_eq!(
        pane(vec![c], |_| {}),
        [
            "Address  TCP *:61234 on every address               Reach    Network",
            "Process  with 1 other                               User     dev",
            "",
            "Running  5MB                                        Clients  none",
            "",
        ]
    );
}

#[test]
fn the_words_for_the_load_have_room() {
    let line = |width, megabytes, percent| {
        let mut web = listener(3000, None, "", "Vite");
        (web.started_at, web.clients) = (Some(0), Some(4));
        web.load = load(megabytes, Some(percent), 5);
        let after_twelve_days = |app: &mut App| app.scanned_at = 12 * 86_400_000;
        pane_in(width, vec![web], after_twelve_days).remove(3)
    };
    for (width, megabytes, percent, words) in [
        (80, 110_000, 1_200, "12d, 110GB, 1200% of one core "),
        (60, 1_400, 120, "12d, 1.4GB, 120% of one core "),
        // The number is whole in every window that has the pane.
        (50, 480, 120, "12d, 480MB, 120% of o… "),
    ] {
        let line = line(width, megabytes, percent);
        assert!(line.starts_with(&format!("Running  {words}")), "{line}");
        assert!(line.ends_with(" Clients  4"), "{line}");
    }
}

#[test]
fn a_sum_that_holds_shared_memory_more_than_once_says_so() {
    let edge = |processes, width| {
        let mut app = App::new();
        let mut web = listener(3000, None, "", "Vite");
        web.load = load(480, Some(85), processes);
        app.conns = vec![web];
        app.apply_filter_and_sort();
        let drawn = text(&screen(&mut app, width, 24));
        drawn
            .into_iter()
            .find(|line| line.starts_with("├ Details "))
    };
    let note = " shared memory counts for each process ┤";
    for width in [50, 80, 200] {
        let several = edge(2, width).unwrap();
        assert!(several.ends_with(note), "{several}");
        let one = edge(1, width).unwrap();
        assert!(one.ends_with("───┤"), "{one}");
    }
}

/// The list beside it can have some all the same.
#[test]
fn without_a_percentage_of_its_own_the_pane_says_what_those_of_the_list_mean() {
    let mut app = App::new();
    let web = |port, load| {
        let mut web = listener(port, Some("/work/shop"), "", "Vite");
        web.load = load;
        web
    };
    app.conns = vec![web(3000, load(480, Some(85), 1)), web(3001, None)];
    app.apply_filter_and_sort();
    let edge = |app: &mut App, width| {
        let drawn = text(&screen(app, width, 24));
        let edge = drawn
            .into_iter()
            .find(|line| line.starts_with("├ Details "));
        edge.unwrap()
    };
    let note = " 100% is one core ┤";
    assert!(edge(&mut app, 80).ends_with("───┤"));
    app.move_cursor(1);
    assert!(edge(&mut app, 80).ends_with(note));
    app.toggle_fold();
    assert!(edge(&mut app, 80).ends_with(note));
    // Without the column there is nothing to explain, and neither without a row.
    assert!(edge(&mut app, 56).ends_with(note));
    assert!(edge(&mut app, 55).ends_with("───┤"));
    app.filter = "nothing".into();
    app.apply_filter_and_sort();
    assert!(edge(&mut app, 80).ends_with("───┤"));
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
fn a_tunnel_is_told_with_its_tool_and_an_open_database_with_the_way_to_close_it() {
    let mut four = listener(5432, None, "", "PostgreSQL");
    (four.pid, four.keep_local) = (Some(7), Some("listen_addresses = 'localhost'"));
    four.local = "*:5432".into();
    let lines = pane(vec![four.clone()], |_| {});
    assert!(lines[0].ends_with("  Reach    Network"), "{lines:?}");
    let service = "Service  PostgreSQL, keep it local: listen_addresses = 'localhost'";
    assert_eq!(lines[2], service);
    // The longest one.
    let mut queue = listener(25672, None, "", "RabbitMQ");
    queue.local = "*:25672".into();
    queue.keep_local = keep_local(&queue);
    let service = &pane(vec![queue], |_| {})[2];
    assert!(
        service.ends_with("distribution.listener.interface = 127.0.0.1"),
        "{service}"
    );

    // The tunnel may lead to one side of the server only.
    let mut web = listener(3000, None, "", "Vite");
    web.pid = Some(8);
    let mut six = web.clone();
    (six.ipv6, six.local, six.opening) = (true, "[::1]:3000".into(), public("cloudflared"));
    let lines = pane(vec![web, six], |_| {});
    assert!(lines[0].ends_with("  Reach    Internet"), "{lines:?}");
    let service = "Service  Vite                                       Tunnel   cloudflared";
    assert_eq!(lines[2], service);
}

#[test]
fn a_tunnel_that_does_not_let_everybody_in_says_whom() {
    for (guests, text) in [
        (Guests::Unknown, "localtunnel, who gets in is not known"),
        (Guests::Password, "localtunnel, asks for a password"),
        (Guests::Token, "localtunnel, asks for a token"),
        (Guests::Account, "localtunnel, asks for an account"),
    ] {
        let mut web = listener(3000, None, "", "Next.js");
        let tool = "localtunnel";
        web.opening = Some(Opening { guests, tool });
        let lines = pane(vec![web], |_| {});
        assert!(lines[0].ends_with("  Reach    Network"), "{lines:?}");
        let tunnel = format!("Service  Next.js          Tunnel   {text}");
        assert_eq!(lines[2], tunnel);
    }
}

#[test]
fn no_other_end_of_a_connection_is_told() {
    let mut c = listener(52011, None, "", "");
    (c.state, c.remote) = ("ESTABLISHED".into(), "192.0.2.7:443".into());
    (c.pid, c.container_engine) = (Some(7), Some("docker"));
    let lines = pane(vec![c], |_| {});
    assert_eq!(lines[1], "Process  node, PID 7, part of docker");
    assert_eq!(lines[0], "Address  TCP 127.0.0.1:52011");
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
fn a_folder_has_its_line_alone() {
    let root = "/work/customers/harbour-and-sons/applications/storefront-2";
    let mut web = listener(3000, Some(root), "", "Vite");
    (web.started_at, web.load) = (Some(0), load(480, Some(85), 5));
    assert_eq!(pane(vec![web], |_| {})[4], format!("Project  {root}"));
}

#[test]
fn a_long_folder_loses_its_start() {
    let root = format!("/work/{}/shop", "deep/".repeat(20));
    let line = &pane(vec![listener(3000, Some(&root), "web", "")], |_| {})[4];
    assert!(line.starts_with("Project  …"), "{line}");
    assert!(line.ends_with("/deep//shop"), "{line}");
}
