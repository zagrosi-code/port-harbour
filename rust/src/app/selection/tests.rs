//! Where the cursor goes when something changes.

use super::*;
use crate::app::SortKey;
use crate::scan::sample::listener;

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

    // The order by port has no headers, but folds the same project later.
    app.move_cursor(1);
    app.toggle_fold();
    for (key, line, lines) in [(SortKey::Port, "4001", 5), (SortKey::Project, "tea", 6)] {
        app.sort_key = key;
        app.apply_filter_and_sort();
        assert_eq!((selected(&app).as_str(), app.lines.len()), (line, lines));
    }
    app.move_cursor(0);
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

    app.filter = "nothing".into();
    app.apply_filter_and_sort();
    assert!(app.lines.is_empty() && app.selected_conn().is_none());
    assert_eq!(filter(&mut app, ""), "3000");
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

    // What takes its place stays selected when it comes back.
    app.replace_connections(vec![listener(1, Some("/work/a"), "", "")]);
    assert_eq!(selected(&app), "1");
    app.replace_connections(vec![listener(1, Some("/work/a"), "", ""), row]);
    assert_eq!(selected(&app), "1");
    app.apply_filter_and_sort();
    assert_eq!(selected(&app), "1");
    app.replace_connections(vec![]);
    assert!(app.selected_conn().is_none());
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

/// Goes through random folds, filters, orders, moves and scans.
#[test]
fn no_change_takes_the_selection_from_a_row_in_view() {
    // A fixed start makes every run the same.
    let mut seed: u64 = 41;
    let mut random = |below: usize| {
        seed = seed
            .wrapping_mul(6_364_136_223_846_793_005)
            .wrapping_add(1_442_695_040_888_963_407);
        (seed >> 33) as usize % below
    };
    let all: Vec<Conn> = (0..12)
        .map(|i| {
            let root = [None, Some("/a/tea"), Some("/b/tea"), Some("/work/shop")][i % 4];
            let mut c = listener(3000 + i as u16, root, "", "");
            (c.pid, c.ipv6) = (Some(i as u32 / 5), i % 3 == 0);
            c
        })
        .collect();
    let mut app = App::new();
    for step in 0..4000 {
        let before = app.target();
        let chosen = app.chosen.clone();
        let action = random(6);
        match action {
            0 | 1 => {
                let there = all.iter().filter(|_| random(4) > 0).cloned().collect();
                app.replace_connections(there);
            }
            2 => app.toggle_fold(),
            3 => {
                app.filter = ["", "", "30", "300", "3005", "shop", "x"][random(7)].into();
                app.apply_filter_and_sort();
            }
            4 => {
                app.sort_key = [SortKey::Project, SortKey::Port][random(2)];
                app.sort_reverse = random(2) == 0;
                app.apply_filter_and_sort();
            }
            _ => app.move_cursor(random(9) as isize - 4),
        }
        let state = format!("step {step}, action {action}, {:?}", app.lines);
        if app.lines.is_empty() {
            continue;
        }
        assert!(app.cursor < app.lines.len(), "{state}");
        assert!(app.is_stop(app.cursor), "{state}");
        let at = Some(app.cursor);
        match action {
            0 | 1 => {
                let stays = app.line_of(&before);
                assert!(stays.is_none() || stays == at, "{state}");
            }
            3 | 4 => {
                let wanted = app.line_of(&chosen).or(app.line_of(&before));
                assert!(wanted.is_none() || wanted == at, "{state}");
            }
            _ => {}
        }
        // What is remembered is selected or out of view.
        let remembered = app.line_of(&app.chosen);
        assert!(remembered.is_none() || remembered == at, "{state}");
    }
}
