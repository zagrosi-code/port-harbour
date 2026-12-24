//! A long random walk through everything that changes the list.

use super::*;

/// What the user chose last, by what is written on the line.
#[derive(Clone, Debug)]
enum Mine {
    Port(u16),
    Project(Project),
}

impl Mine {
    fn selected(app: &App) -> Self {
        match &app.lines[app.cursor] {
            Line::Entry(entry) => Self::Port(app.conns[entry.first].port),
            Line::Header(group) => Self::Project(group.project.clone()),
        }
    }

    /// Its line, or the folded header that hides it.
    fn line(&self, app: &App) -> Option<usize> {
        let is_it = |entry: &Entry| match self {
            Self::Port(port) => app.conns[entry.first].port == *port,
            Self::Project(project) => Project::of(&app.conns[entry.first]) == *project,
        };
        app.lines.iter().position(|line| match line {
            Line::Entry(entry) => is_it(entry),
            Line::Header(group) => group.folded && group.entries.iter().any(is_it),
        })
    }
}

/// Goes through random folds, filters, orders, moves and scans.
#[test]
fn what_the_user_chose_is_selected_whenever_it_is_in_view() {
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
    let mut mine: Option<Mine> = None;
    for step in 0..4000 {
        let before = app.selected_conn().map(|c| Mine::Port(c.port));
        let action = random(6);
        match action {
            0 | 1 => {
                let there = all.iter().filter(|_| random(4) > 0).cloned().collect();
                app.replace_connections(there);
            }
            2 => {
                app.choose();
                app.toggle_fold();
            }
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
        if app.lines.is_empty() {
            continue;
        }
        let state = format!("step {step}, action {action}, {mine:?}, {:?}", app.lines);
        assert!(app.cursor < app.lines.len(), "{state}");
        assert!(app.is_stop(app.cursor), "{state}");

        let line = |mine: &Option<Mine>| mine.as_ref()?.line(&app);
        let wanted = match action {
            // Folding is about the row in view, which may be another one.
            2 if before.is_some() => line(&before),
            5 => None,
            _ => line(&mine).or(line(&before)),
        };
        assert!(wanted.is_none_or(|line| line == app.cursor), "{state}");

        // A folded header may stand for the row that it hides.
        let is_mine = line(&mine) == Some(app.cursor);
        let is_row = app.selected_conn().is_some();
        if mine.is_none() || (is_mine && is_row) || (!is_mine && matches!(action, 2 | 5)) {
            mine = match (action, before) {
                (2, Some(before)) => Some(before),
                _ => Some(Mine::selected(&app)),
            };
        }
    }
}
