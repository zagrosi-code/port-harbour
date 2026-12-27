//! A long random walk through everything that changes the list.

use super::*;
use crate::conn::sample::load;

/// What a line is about, by what is written on it.
#[derive(Clone, Debug)]
struct Mine {
    project: Project,
    /// The port and the process. A header has none.
    server: Option<(u16, Option<u32>)>,
}

impl Mine {
    fn selected(app: &App) -> Option<Self> {
        Some(Self {
            project: app.selected_project()?,
            server: app.selected_conn().map(|c| (c.port, c.pid)),
        })
    }

    /// Its lines, or the folded headers that hide it. `anyone` at its port counts, or only
    /// itself.
    fn lines(&self, app: &App, anyone: bool) -> Vec<usize> {
        let is_it = |entry: &Entry| {
            let c = &app.conns[entry.first];
            match self.server {
                Some((port, pid)) => c.port == port && (anyone || c.pid == pid),
                None => Project::of(c) == self.project,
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
    fn choose(mine: Option<Self>, app: &App) -> Option<Self> {
        let Some(selected) = Self::selected(app) else {
            return mine;
        };
        // A folded header may stand for the row that it hides.
        let is_hidden_here = |mine: &Self| {
            selected.server.is_none()
                && selected.project == mine.project
                && mine.lines(app, true).contains(&app.cursor)
        };
        mine.filter(is_hidden_here).or(Some(selected))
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
    // Whether the cursor stays on the first line, whatever comes there. An empty list has no row
    // that would end that.
    let mut stays_first = false;
    for step in 0..6000 {
        let before = Mine::selected(&app);
        let action = random(7);
        match action {
            0 | 1 => {
                for server in &mut all {
                    if random(8) == 0 {
                        // It was started again.
                        server.pid = server.pid.map(|pid| pid + 100);
                    }
                    server.load = load(random(3) as u64, Some(random(3) as u64), 1);
                }
                let there = all.iter().filter(|_| random(4) > 0).cloned().collect();
                app.replace_connections(there);
            }
            2 => {
                app.choose();
                mine = Mine::choose(mine, &app);
                stays_first &= app.lines.is_empty();
                app.toggle_fold();
            }
            3 => {
                app.filter = ["", "", "30", "300", "3005", "shop", "x"][random(7)].into();
                app.apply_filter_and_sort();
            }
            4 => {
                let key = [
                    SortKey::Project,
                    SortKey::Port,
                    SortKey::Cpu,
                    SortKey::Memory,
                ][random(4)];
                stays_first = key.is_by_load() && (stays_first || !app.sort_key.is_by_load());
                app.order_by(key, random(2) == 0);
            }
            5 => {
                app.move_cursor(random(9) as isize - 4);
                mine = Mine::choose(mine, &app);
                stays_first &= app.lines.is_empty();
            }
            _ => {
                app.move_to_first();
                mine = Mine::choose(mine, &app);
                stays_first = app.sort_key.is_by_load();
            }
        }
        if app.lines.is_empty() {
            continue;
        }
        let state = format!("step {step}, action {action}, {mine:?}, {:?}", app.lines);
        assert!(app.cursor < app.lines.len(), "{state}");
        assert!(app.is_stop(app.cursor), "{state}");
        if stays_first {
            assert_eq!(app.cursor, 0, "{state}");
            continue;
        }

        let lines = |mine: &Option<Mine>| {
            let lines = |anyone| mine.as_ref().map(|mine| mine.lines(&app, anyone));
            [false, true].map(|anyone| lines(anyone).unwrap_or_default())
        };
        let [itself, at_its_port] = lines(&mine);
        let [same, at_same_port] = lines(&before);
        // Who took its place keeps it.
        let successor = at_its_port.iter().filter(|line| same.contains(line));
        let successor = successor.copied().collect();
        let wanted = [&itself, &successor, &at_its_port, &same, &at_same_port];
        let wanted = wanted.into_iter().find(|lines| !lines.is_empty());
        // A move goes wherever the user wants.
        let is_moved = action >= 5;
        assert!(
            is_moved || wanted.is_none_or(|lines| lines.contains(&app.cursor)),
            "{state}"
        );

        // An open project is its first row from now on, and so is the start of the list.
        let is_open = |mine: &Mine| mine.server.is_none() && itself.contains(&app.cursor);
        if mine.as_ref().is_none_or(is_open) && app.selected_conn().is_some() {
            mine = Mine::selected(&app);
        }
    }
}
