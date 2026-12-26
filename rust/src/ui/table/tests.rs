//! What is in view of a long list, and what an empty one says.

use std::path::Path;

use super::*;
use crate::app::Show;
use crate::conn::sample::listener;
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
                    .position(|l| l.contains(&format!("▶ ● {port}")));
                let headers = drawn.iter().take(row.expect("the row is in view"));
                let last = headers.rev().find(|l| l.contains('▾')).expect("a header");
                assert!(
                    last.contains(&format!("▾ {name}  12 listeners")),
                    "{drawn:#?}"
                );
            }
        }
        // The end of the list leaves no room below it.
        app.move_cursor(isize::MAX);
        let drawn = text(&screen(&mut app, 80, height));
        assert!(
            drawn[usize::from(height) - 3].contains("▶ ● 3035"),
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

#[test]
fn a_list_of_one_line_shows_the_selected_row() {
    let mut app = list(vec![
        listener(3000, None, "", ""),
        listener(3001, None, "", ""),
    ]);
    app.move_cursor(1);
    let drawn = text(&screen(&mut app, 80, 5));
    assert!(drawn[2].starts_with("║▶ ● 3001 "), "{drawn:#?}");
    app.filter = "300".into();
    app.apply_filter_and_sort();
    let drawn = text(&screen(&mut app, 80, 8));
    assert!(drawn[5].starts_with("║▶ ● 3001 "), "{drawn:#?}");
}

#[test]
fn an_empty_list_says_why() {
    let mut app = list(Vec::new());
    let says = |app: &mut App, words: &str| {
        let drawn = text(&screen(app, 80, 12)).join("\n");
        assert!(drawn.contains(words), "{words} in\n{drawn}");
    };
    says(&mut app, "Nothing that this user can see listens here.");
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
    assert!(drawn[3].starts_with("║▾ shop  1 listener, 1 connection  "));
    // The package has the name of the folder.
    assert!(
        drawn[4].starts_with("║▶ ● 3000  ~Node/Dev      node  "),
        "{drawn:#?}"
    );
    assert!(drawn[6].starts_with("║▾ No project  1 listener  "));
    app.toggle_fold();
    let folded = screen(&mut app, 80, 12);
    assert!(text(&folded)[3].starts_with("║▸ shop  1 listener, 1 connection  "));
    assert_eq!(folded[(5, 3)].bg, p::FRAME);
}

#[test]
fn columns_come_one_by_one_and_stay_in_every_wider_window() {
    let mut open = listener(52011, None, "", "");
    (open.state, open.remote) = ("ESTABLISHED".into(), "192.0.2.7:443".into());
    let mut app = list(vec![open]);
    // Of a title with two words, a narrow column has only the first.
    let titles = TITLES.map(|title| title.trim().split(' ').next().unwrap());
    for listening_only in [true, false] {
        app.listening_only = listening_only;
        let mut before = 3;
        for width in 40..=200 {
            let drawn = text(&screen(&mut app, width, 14));
            let head: Vec<_> = drawn[2].split([' ', '║']).collect();
            let count = titles.iter().filter(|title| head.contains(title)).count();
            assert!(titles[..count].iter().all(|title| head.contains(title)));
            assert!((before..=before + 1).contains(&count), "{width}: {head:?}");
            let has_address = drawn[4].contains(" 127.0.0.1:52011 ");
            assert_eq!(has_address, count > 10, "{width}: {}", drawn[4]);
            before = count;
        }
        assert_eq!(before, 12);
    }
}
