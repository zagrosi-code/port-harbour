//! Where the cursor goes when something changes.

mod walk;

use super::*;
use crate::app::SortKey;
use crate::conn::sample::listener;

/// Two projects and a listener without one: shop 3000 and 3001, tea 4000 and 4001,
/// and 9000.
fn harbour() -> App {
    let mut app = App::new();
    app.replace_connections(vec![
        listener(9000, None, "", ""),
        listener(4001, Some("/work/tea"), "", ""),
        listener(4000, Some("/work/tea"), "", ""),
        listener(3001, Some("/work/shop"), "", ""),
        listener(3000, Some("/work/shop"), "", ""),
    ]);
    app
}

/// The selected port, or the name of the selected project.
fn selected(app: &App) -> String {
    match &app.lines[app.cursor] {
        Line::Header(group) => group.label.clone(),
        Line::Entry(entry) => app.conns[entry.first].port.to_string(),
    }
}

fn filter(app: &mut App, text: &str) -> String {
    app.filter = text.into();
    app.apply_filter_and_sort();
    selected(app)
}

#[test]
fn the_cursor_moves_over_open_headers_and_stops_at_the_ends() {
    let mut app = harbour();
    let mut path = vec![selected(&app)];
    for rows in [-1, 1, 1, 10, 1, -1, isize::MIN, isize::MAX] {
        app.move_cursor(rows);
        path.push(selected(&app));
    }
    let expected = [
        "3000", "3000", "3001", "4000", "9000", "9000", "4001", "3000", "9000",
    ];
    assert_eq!(path, expected);
    App::new().move_cursor(1);
}

#[test]
fn a_fold_hides_the_row_and_brings_it_back() {
    let mut app = harbour();
    app.move_cursor(3);
    assert_eq!(selected(&app), "4001");
    app.toggle_fold();
    assert_eq!((selected(&app), app.lines.len()), ("tea".into(), 6));
    assert!(app.selected_conn().is_none());
    app.toggle_fold();
    assert_eq!((selected(&app), app.lines.len()), ("4001".into(), 8));

    // A header that the user went to opens at its first row.
    app.toggle_fold();
    app.move_cursor(-1);
    app.move_cursor(1);
    app.toggle_fold();
    assert_eq!(selected(&app), "4000");
    for is_reverse in [true, false] {
        app.sort_reverse = is_reverse;
        app.apply_filter_and_sort();
        assert_eq!(selected(&app), "4000");
    }

    // The order by port has no headers, but folds the same project later.
    app.move_cursor(1);
    app.toggle_fold();
    for (key, line, lines) in [(SortKey::Port, "4001", 5), (SortKey::Project, "tea", 6)] {
        app.sort_key = key;
        app.apply_filter_and_sort();
        assert_eq!((selected(&app).as_str(), app.lines.len()), (line, lines));
    }
    // There, a header that the user went to is its first row.
    app.move_cursor(-1);
    app.move_cursor(1);
    app.sort_key = SortKey::Port;
    app.apply_filter_and_sort();
    assert_eq!(selected(&app), "4000");
}

#[test]
fn a_filter_gives_the_row_back_unless_the_user_chose_another() {
    let mut app = harbour();
    app.move_cursor(3);
    assert_eq!(filter(&mut app, "300"), "3001");
    assert_eq!(filter(&mut app, "3000"), "3000");
    assert_eq!(filter(&mut app, ""), "4001");
    filter(&mut app, "300");
    app.move_cursor(-1);
    assert_eq!(filter(&mut app, ""), "3000");

    app.move_cursor(1);
    app.filter = "nothing".into();
    app.apply_filter_and_sort();
    assert!(app.lines.is_empty() && app.selected_conn().is_none());
    // There is no other one to choose.
    app.choose();
    assert_eq!(filter(&mut app, ""), "3001");
}

#[test]
fn another_order_gives_back_the_row_that_the_user_chose() {
    let mut app = harbour();
    app.move_cursor(3);
    for (key, expected) in [
        (SortKey::Port, "4001"),
        (SortKey::Cpu, "3000"),
        (SortKey::Memory, "3000"),
        (SortKey::Proto, "4001"),
    ] {
        app.order_by(key, false);
        assert_eq!(selected(&app), expected, "{key:?}");
    }
    // The first one of an order by load is as good as any other, once it is taken.
    app.order_by(SortKey::Cpu, true);
    assert_eq!(selected(&app), "9000");
    app.choose();
    for (key, is_reverse) in [
        (SortKey::Cpu, false),
        (SortKey::Memory, true),
        (SortKey::Port, true),
    ] {
        app.order_by(key, is_reverse);
        assert_eq!(selected(&app), "9000", "{key:?}");
    }
    // So is the only one that a filter leaves, though the cursor cannot move there.
    app.order_by(SortKey::Cpu, false);
    assert_eq!(filter(&mut app, "4001"), "4001");
    app.move_cursor(1);
    assert_eq!(filter(&mut app, ""), "4001");
    app.move_to_first();
    assert_eq!(selected(&app), "3000");
    app.order_by(SortKey::Cpu, true);
    assert_eq!(selected(&app), "9000");
}

#[test]
fn a_scan_keeps_the_row_while_others_come_and_go() {
    let mut app = harbour();
    app.move_cursor(2);
    let row = listener(4000, Some("/work/tea"), "", "");
    app.replace_connections(vec![row.clone()]);
    assert_eq!(selected(&app), "4000");
    app.replace_connections(vec![
        listener(1, Some("/work/a"), "", ""),
        row.clone(),
        listener(2, Some("/work/a"), "", ""),
    ]);
    assert_eq!(selected(&app), "4000");

    // Started again, it has another process.
    let mut again = row.clone();
    again.pid = Some(7);
    app.replace_connections(vec![listener(1, Some("/work/a"), "", ""), again]);
    assert_eq!(selected(&app), "4000");

    // It may be away for a moment. Another row is selected then, but not chosen.
    let other = listener(1, Some("/work/a"), "", "");
    for (is_taken, expected) in [(false, "4000"), (true, "1")] {
        app.replace_connections(vec![other.clone()]);
        assert_eq!(selected(&app), "1");
        if is_taken {
            app.choose();
        }
        app.replace_connections(vec![other.clone(), row.clone()]);
        assert_eq!(selected(&app), expected);
    }
    app.replace_connections(vec![]);
    assert!(app.selected_conn().is_none());

    // The first row of all counts as chosen, although nobody went there.
    let mut app = App::new();
    for (there, expected) in [(2, "1"), (1, "2"), (2, "1")] {
        let rows = [2, 1].map(|port| listener(port, None, "", ""));
        app.replace_connections(rows[..there].to_vec());
        assert_eq!(selected(&app), expected);
    }
}

#[test]
fn connections_of_one_port_are_told_apart_by_their_other_end() {
    let mut app = App::new();
    app.sort_key = SortKey::Port;
    let [a, b] = ["127.0.0.1:1111", "127.0.0.1:2222"].map(|remote| {
        let mut c = listener(8000, None, "", "");
        c.remote = remote.into();
        c
    });
    app.replace_connections(vec![a.clone(), b.clone()]);
    app.move_cursor(1);
    app.replace_connections(vec![b.clone(), a.clone()]);
    assert_eq!(app.selected_conn().unwrap().remote, b.remote);
    app.replace_connections(vec![a.clone()]);
    assert_eq!(app.selected_conn().unwrap().remote, a.remote);
}

#[test]
fn a_server_keeps_the_selection_when_it_loses_or_gets_its_other_side() {
    let [four, six] = [("127.0.0.1:3000", false), ("[::1]:3000", true)].map(|side| {
        let mut c = listener(3000, None, "", "");
        (c.pid, c.local, c.ipv6) = (Some(7), side.0.into(), side.1);
        c
    });
    let other = listener(2999, None, "", "");
    let mut app = App::new();
    app.replace_connections(vec![other.clone(), four.clone(), six.clone()]);
    app.move_cursor(1);
    for sides in [vec![six.clone()], vec![four.clone(), six], vec![four]] {
        app.replace_connections([vec![other.clone()], sides].concat());
        assert_eq!(selected(&app), "3000");
    }
}

/// Programs that look for others on the network all listen at one address.
#[test]
fn programs_at_one_address_are_told_apart() {
    let in_project = |pid: u32, root| {
        let mut c = listener(5353, root, "", "");
        (c.pid, c.process) = (Some(pid), format!("app{pid}"));
        c
    };
    let row = |pid| in_project(pid, None);
    let pid = |app: &App| app.selected_conn().unwrap().pid.unwrap();
    let mut app = App::new();
    app.replace_connections([7, 8, 9].map(row).to_vec());
    app.move_cursor(1);
    filter(&mut app, "app9");
    assert_eq!(pid(&app), 9);
    filter(&mut app, "");
    assert_eq!(pid(&app), 8);
    app.replace_connections([7, 9].map(row).to_vec());
    app.replace_connections([7, 8, 9].map(row).to_vec());
    assert_eq!(pid(&app), 8);

    // The user takes the one that a filter shows.
    filter(&mut app, "app9");
    app.choose();
    filter(&mut app, "");
    assert_eq!(pid(&app), 9);

    // Started again, any of them will do, but it has to stay the same one.
    app.replace_connections([11, 12].map(row).to_vec());
    let successor = pid(&app);
    for is_reverse in [true, false] {
        app.sort_reverse = is_reverse;
        app.apply_filter_and_sort();
        assert_eq!(pid(&app), successor);
    }

    // A folded project can hide one of them, and is no other's place for that.
    let mut app = App::new();
    app.replace_connections(vec![in_project(8, Some("/work/tea")), row(7)]);
    app.toggle_fold();
    app.move_cursor(1);
    assert_eq!(filter(&mut app, "app8"), "tea");
    app.choose();
    assert_eq!(filter(&mut app, ""), "tea");
}
