//! What is in view of a long list, and what an empty one says.

use std::path::Path;

use crossterm::event::KeyCode;

use super::*;
use crate::app::{Show, SortKey};
use crate::conn::sample::{listener, load};
use crate::conn::Conn;
use crate::keys::handle_key;
use crate::scans::Scan;
use crate::ui::tests::{screen, text};

fn list(conns: Vec<Conn>) -> App {
    let mut app = App::new();
    app.parts = [Show::Never; 3];
    app.conns = conns;
    app.apply_filter_and_sort();
    (app.tick, app.scan_at) = (1, None);
    app
}

#[test]
fn the_selected_row_and_its_project_are_always_in_view() {
    let projects = ["/work/shop", "/work/tea", "/work/tide"];
    let rows = (0..36).map(|i| listener(3000 + i, Some(projects[usize::from(i / 12)]), "", ""));
    let mut app = list(rows.collect());
    for height in [7, 8, 12, 24] {
        for rows in [1, -1, 10, -10] {
            for _ in 0..40 {
                app.move_cursor(rows);
                let port = app.selected_conn().unwrap().port;
                let name = Path::new(projects[usize::from((port - 3000) / 12)]);
                let name = name.file_name().unwrap().to_str().unwrap();
                let drawn = text(&screen(&mut app, 80, height));
                let row = drawn
                    .iter()
                    .position(|l| l.contains(&format!("▶ ▲ {port}")));
                let headers = drawn.iter().take(row.expect("the row is in view"));
                let last = headers.rev().find(|l| l.contains('▾')).expect("a header");
                assert!(last.contains(&format!("▾ {name}  12 ports")), "{drawn:#?}");
            }
        }
        // The end of the list leaves no room below it.
        app.move_cursor(isize::MAX);
        let drawn = text(&screen(&mut app, 80, height));
        assert!(
            drawn[usize::from(height) - 3].contains("▶ ▲ 3035"),
            "{drawn:#?}"
        );
    }
}

#[test]
fn an_order_without_headers_uses_every_line() {
    let mut app = list((0..36).map(|i| listener(3000 + i, None, "", "")).collect());
    app.sort_key = SortKey::Port;
    app.apply_filter_and_sort();
    app.move_cursor(5);
    app.move_cursor(-5);
    let drawn = text(&screen(&mut app, 80, 8));
    for (y, port) in [(3, "3000"), (4, "3001"), (5, "3002")] {
        assert!(drawn[y].contains(port), "{drawn:#?}");
    }
}

/// Whoever has just sorted by load wants to see that one, and not where another row went.
#[test]
fn the_heaviest_server_is_in_view_until_the_user_takes_a_row() {
    // One of forty is busy.
    let servers = |busy: u16| {
        let server = |port| {
            let mut c = listener(port, None, "", "");
            c.load = load(50, Some(if port == busy { 120 } else { 0 }), 1);
            c
        };
        (3000..3040).map(server).collect::<Vec<_>>()
    };
    let scan = |app: &mut App, busy| {
        app.show(Ok(Scan {
            conns: servers(busy),
            ..Scan::default()
        }));
    };
    let press = |app: &mut App, code: KeyCode| handle_key(app, code.into());
    // The first row and the selected one.
    let ports = |app: &mut App| {
        let drawn = text(&screen(app, 80, 24));
        let port = |line: &String| line.split_whitespace().find_map(|word| word.parse().ok());
        let selected = drawn.iter().find(|line| line.contains('▶')).unwrap();
        (port(&drawn[3]).unwrap(), port(selected).unwrap())
    };
    let mut app = list(servers(3031));
    app.move_cursor(4);
    press(&mut app, KeyCode::Char('s'));
    assert_eq!(ports(&mut app), (3000, 3004));
    press(&mut app, KeyCode::Char('s'));
    assert_eq!(app.sort_key, SortKey::Cpu);
    assert_eq!(ports(&mut app), (3031, 3031));
    scan(&mut app, 3017);
    assert_eq!(ports(&mut app), (3017, 3017));

    // A row that the user goes to is followed, wherever it goes.
    press(&mut app, KeyCode::Down);
    assert_eq!(ports(&mut app), (3017, 3000));
    scan(&mut app, 3025);
    assert_eq!(ports(&mut app), (3025, 3000));
    for (key, order) in [('S', "cpu ▲"), ('S', "cpu ▼"), ('s', "memory ▼")] {
        press(&mut app, KeyCode::Char(key));
        assert_eq!(ports(&mut app).1, 3000, "{order}");
        let drawn = text(&screen(&mut app, 80, 24)).concat();
        assert!(drawn.contains(order), "{order} in {drawn}");
    }
    app.order_by(SortKey::Cpu, false);
    press(&mut app, KeyCode::Home);
    scan(&mut app, 3009);
    assert_eq!(ports(&mut app), (3009, 3009));
    // So is one that the user did something with.
    press(&mut app, KeyCode::Char('y'));
    scan(&mut app, 3039);
    assert_eq!(app.selected_conn().unwrap().port, 3009);
}

/// Whoever looks for the last port first may look for the heaviest server next.
#[test]
fn an_order_by_load_starts_with_the_heaviest_whatever_was_reversed_before() {
    let server = |(port, percent)| {
        let mut c = listener(port, None, "", "");
        c.load = load(50, percent, 1);
        c
    };
    let mut app = list(
        [(3000, Some(0)), (3001, None), (3002, Some(120))]
            .map(server)
            .into(),
    );
    let mut first = |key: char| {
        handle_key(&mut app, KeyCode::Char(key).into());
        let drawn = text(&screen(&mut app, 80, 14));
        (
            app.sort_key.label(),
            drawn[3]
                .split_whitespace()
                .find_map(|word| word.parse().ok()),
        )
    };
    first('S');
    assert_eq!(first('s'), ("port", Some(3002)));
    assert_eq!(first('s'), ("cpu", Some(3002)));
    // From there it is the user's word again.
    assert_eq!(first('S'), ("cpu", Some(3001)));
    assert_eq!(first('s'), ("memory", Some(3000)));
}

#[test]
fn a_list_of_one_line_shows_the_selected_row() {
    let mut app = list(vec![
        listener(3000, None, "", ""),
        listener(3001, None, "", ""),
    ]);
    app.move_cursor(1);
    let drawn = text(&screen(&mut app, 80, 5));
    assert!(drawn[2].starts_with("│▶ ▲ 3001 "), "{drawn:#?}");
    app.filter = "300".into();
    app.apply_filter_and_sort();
    let drawn = text(&screen(&mut app, 80, 8));
    assert!(drawn[5].starts_with("│▶ ▲ 3001 "), "{drawn:#?}");
}

#[test]
fn an_empty_list_says_why() {
    let mut app = list(Vec::new());
    let says = |app: &mut App, words: &str| {
        let drawn = text(&screen(app, 80, 12)).join("\n");
        assert!(drawn.contains(words), "{words} in\n{drawn}");
    };
    says(&mut app, "No listening port found that this user can see.");
    app.failure = Some("no more files".into());
    says(&mut app, "Nothing is known yet. r scans again.");
    app.tick = 0;
    says(&mut app, "Looking at the ports…");
    let mut app = list(vec![listener(3000, None, "", "")]);
    app.network_only = true;
    app.apply_filter_and_sort();
    // Servers of others are not in sight, so this is no all-clear.
    let words = "No TCP port is known to be open to the network. e shows the rest.";
    says(&mut app, words);
    app.filter = "tea".into();
    app.apply_filter_and_sort();
    says(&mut app, "Nothing matches the filter. Esc clears it.");
}

#[test]
fn a_header_counts_and_a_folded_one_says_so() {
    let mut open = listener(3001, Some("/work/shop"), "", "");
    open.state = "ESTABLISHED".into();
    let shop = listener(3000, Some("/work/shop"), "Shop", "");
    let mut app = list(vec![shop, open.clone(), listener(80, None, "", "")]);
    let drawn = text(&screen(&mut app, 80, 12));
    assert!(drawn[3].starts_with("│▾ shop  1 port, 1 connection  "));
    // The package has the name of the folder.
    assert!(
        drawn[4].starts_with("│▶ ▲ 3000  ~Node/Dev      node  "),
        "{drawn:#?}"
    );
    assert!(drawn[6].starts_with("│▾ Without a project  1 port  "));
    app.toggle_fold();
    let folded = screen(&mut app, 80, 12);
    assert!(text(&folded)[3].starts_with("│▸ shop  1 port, 1 connection  "));
    assert_eq!(folded[(5, 3)].bg, p::ACCENT);
}

#[test]
fn a_header_gives_up_its_words_before_its_name() {
    let root = Some("/work/weather-station");
    let mut app = list(vec![listener(3000, root, "", "")]);
    for (width, header) in [
        (30, "│▾ weather-station  1 port   │"),
        (24, "│▾ weather-station  1  │"),
    ] {
        assert_eq!(text(&screen(&mut app, width, 12))[3], header);
    }
}

#[test]
fn columns_come_one_by_one_and_stay_in_every_wider_window() {
    let mut open = listener(52011, None, "", "");
    (open.state, open.remote) = ("ESTABLISHED".into(), "192.0.2.7:443".into());
    let mut app = list(vec![open]);
    // Of a title with two words, a narrow column has only the first.
    let titles = COLUMNS.map(|(title, ..)| title.trim().split(' ').next().unwrap());
    for (listening_only, sort_key) in [
        (true, SortKey::Project),
        (false, SortKey::Project),
        (false, SortKey::Memory),
    ] {
        (app.listening_only, app.sort_key) = (listening_only, sort_key);
        app.apply_filter_and_sort();
        let row = if sort_key == SortKey::Project { 4 } else { 3 };
        let mut before = vec!["PORT", "SERVICE", "PROJECT"];
        for width in 40..=200 {
            let drawn = text(&screen(&mut app, width, 14));
            let head: Vec<_> = drawn[2].split([' ', '│']).collect();
            let now: Vec<_> = titles.into_iter().filter(|t| head.contains(t)).collect();
            assert!(before.iter().all(|title| now.contains(title)), "{width}");
            assert!(now.len() <= before.len() + 1, "{width}: {head:?}");
            // Listeners have no other end, and little room for it.
            let ends = [("LOCAL", " 127.0.0.1:52011 "), ("REMOTE", " 192.0.2.7:443")];
            for (title, value) in ends.into_iter().take(if listening_only { 1 } else { 2 }) {
                let is_there = drawn[row].contains(value);
                assert_eq!(is_there, now.contains(&title), "{width}: {}", drawn[row]);
            }
            before = now;
        }
        assert_eq!(before, titles);
    }
}

/// Nothing else tells them apart.
#[test]
fn connections_show_their_ends_before_a_load_that_they_do_not_have() {
    let remotes = ["192.0.2.7:443", "192.0.2.8:443"];
    let connections = remotes.map(|remote| {
        let mut c = listener(52011, None, "", "");
        (c.state, c.remote) = ("ESTABLISHED".into(), remote.into());
        c
    });
    let mut app = list(connections.into());
    app.listening_only = false;
    let mut lines = |sort_key, width| {
        app.sort_key = sort_key;
        app.apply_filter_and_sort();
        text(&screen(&mut app, width, 14))
    };
    let drawn = lines(SortKey::Port, 120);
    for (row, remote) in remotes.into_iter().enumerate() {
        assert!(drawn[3 + row].contains(remote), "{drawn:#?}");
    }
    assert!(!drawn[2].contains("MEMORY"), "{drawn:#?}");
    // Whoever sorts by the load wants to see it.
    let drawn = lines(SortKey::Cpu, 80);
    assert!(drawn[2].contains("CPU  MEMORY"), "{drawn:#?}");
}

/// It looks like a tenth of itself without one of its digits.
#[test]
fn a_percentage_loses_its_sign_before_a_digit() {
    let mut app = list(vec![listener(3000, None, "", "")]);
    let mut cpu = |percent| {
        app.conns[0].load = load(50, Some(percent), 1);
        let drawn = text(&screen(&mut app, 80, 14));
        let start = text::width(drawn[2].split("  CPU").next().unwrap());
        drawn[4].chars().skip(start).take(5).collect::<String>()
    };
    assert_eq!(
        [5, 1_200, 12_800].map(&mut cpu),
        ["   5%", "1200%", "12800"]
    );
}

#[test]
fn without_the_details_the_edge_says_what_a_percentage_means() {
    let root = "/work/a/deep/folder/for/the/shop";
    let mut app = list(vec![listener(3000, Some(root), "", "")]);
    let mut edge = |width| text(&screen(&mut app, width, 14)).remove(12);
    let words = "└ 100% is one core ─";
    let line = edge(80);
    assert!(line.starts_with(words), "{line}");
    assert!(line.ends_with(&format!("─ {root} ┘")), "{line}");
    // In a narrow window the folder gives way.
    let line = edge(56);
    assert!(line.starts_with(words), "{line}");
    assert!(line.ends_with("─ …/deep/folder/for/the/shop ┘"), "{line}");
    // Without the column there is nothing to explain.
    let line = edge(55);
    assert!(line.starts_with("└─"), "{line}");
    assert!(line.ends_with(&format!("─ {root} ┘")), "{line}");
}
