//! A long random walk through everything that changes the list.

use super::*;

/// What a line is about, by what is written on it.
#[derive(Clone, Debug)]
enum Mine {
    Server { port: u16, pid: Option<u32> },
    Project(Project),
}

impl Mine {
    fn selected(app: &App) -> Option<Self> {
        Some(match app.lines.get(app.cursor)? {
            Line::Entry(entry) => {
                let c = &app.conns[entry.first];
                Self::Server {
                    port: c.port,
                    pid: c.pid,
                }
            }
            Line::Header(group) => Self::Project(group.project.clone()),
        })
    }

    /// Its lines, or the folded headers that hide it. `anyone` at its port counts, or only
    /// itself.
    fn lines(mine: &Option<Self>, app: &App, anyone: bool) -> Vec<usize> {
        let is_it = |entry: &Entry| {
            let c = &app.conns[entry.first];
            match mine {
                Some(Self::Server { port, pid }) => c.port == *port && (anyone || c.pid == *pid),
                Some(Self::Project(project)) => Project::of(c) == *project,
                None => false,
            }
        };
        let is_mine = |line: &Line| match line {
            Line::Entry(entry) => is_it(entry),
            Line::Header(group) => group.folded && group.entries.iter().any(is_it),
        };
        (0..app.lines.len())
            .filter(|&i| is_mine(&app.lines[i]))
            .collect()
    }

    /// What the user chooses by doing something with the selected line.
    fn choose(mine: &mut Option<Self>, app: &App) {
        let [itself, at_its_port] = [false, true].map(|anyone| Self::lines(mine, app, anyone));
        let place = if itself.is_empty() {
            at_its_port
        } else {
            itself
        };
        // A folded header may stand for the row that it hides.
        if app.selected_conn().is_some() || !place.contains(&app.cursor) {
            *mine = Self::selected(app).or(mine.take());
        }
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
    // Some ports have two programs, in different projects.
    let mut all: Vec<Conn> = (0..12)
        .map(|i| {
            let root = [None, Some("/a/tea"), Some("/b/tea"), Some("/work/shop")][i / 3];
            let port = i as u16 % 8;
            let mut c = listener(3000 + port, root, "", "");
            (c.pid, c.ipv6) = (Some(i as u32), port.is_multiple_of(3));
            c
        })
        .collect();
    let mut app = App::new();
    let mut mine: Option<Mine> = None;
    for step in 0..6000 {
        let before = Mine::selected(&app);
        let action = random(6);
        match action {
            0 | 1 => {
                for server in &mut all {
                    if random(8) == 0 {
                        // It was started again.
                        server.pid = server.pid.map(|pid| pid + 100);
                    }
                }
                let there = all.iter().filter(|_| random(4) > 0).cloned().collect();
                app.replace_connections(there);
            }
            2 => {
                app.choose();
                Mine::choose(&mut mine, &app);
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
            _ => {
                app.move_cursor(random(9) as isize - 4);
                Mine::choose(&mut mine, &app);
            }
        }
        if app.lines.is_empty() {
            continue;
        }
        let state = format!("step {step}, action {action}, {mine:?}, {:?}", app.lines);
        assert!(app.cursor < app.lines.len(), "{state}");
        assert!(app.is_stop(app.cursor), "{state}");

        let [itself, at_its_port] = [false, true].map(|anyone| Mine::lines(&mine, &app, anyone));
        let [same, at_same_port] = [false, true].map(|anyone| Mine::lines(&before, &app, anyone));
        // Who took its place keeps it.
        let successor = at_its_port.iter().filter(|line| same.contains(line));
        let successor = successor.copied().collect();
        let wanted = [&itself, &successor, &at_its_port, &same, &at_same_port];
        let wanted = wanted.into_iter().find(|lines| !lines.is_empty());
        // A move goes wherever the user wants.
        let is_moved = action == 5;
        assert!(
            is_moved || wanted.is_none_or(|lines| lines.contains(&app.cursor)),
            "{state}"
        );

        // An open project is its first row from now on, and so is the start of the list.
        let is_open = matches!(mine, Some(Mine::Project(_))) && itself.contains(&app.cursor);
        if (mine.is_none() || is_open) && app.selected_conn().is_some() {
            mine = Mine::selected(&app);
        }
    }
}
