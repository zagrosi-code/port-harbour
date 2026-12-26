//! Which rows the list shows, and in what order.

use std::cmp::Ordering;

use super::entries::pair;
use super::{App, Line};
use crate::conn::Conn;
use crate::filter::match_filter;
use crate::reach::Reach;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SortKey {
    Project,
    Port,
    Cpu,
    Memory,
    Proto,
    State,
    Pid,
    Process,
    User,
}

impl SortKey {
    pub const ALL: [SortKey; 9] = [
        SortKey::Project,
        SortKey::Port,
        SortKey::Cpu,
        SortKey::Memory,
        SortKey::Proto,
        SortKey::State,
        SortKey::Pid,
        SortKey::Process,
        SortKey::User,
    ];
    pub fn label(&self) -> &'static str {
        match self {
            SortKey::Project => "project",
            SortKey::Port => "port",
            SortKey::Cpu => "cpu",
            SortKey::Memory => "memory",
            SortKey::Proto => "proto",
            SortKey::State => "state",
            SortKey::Pid => "pid",
            SortKey::Process => "process",
            SortKey::User => "user",
        }
    }
    pub fn next(self) -> SortKey {
        let i = Self::ALL.iter().position(|s| *s == self).unwrap_or(0);
        Self::ALL[(i + 1) % Self::ALL.len()]
    }
    /// Whoever looks for the cause of a slow computer wants the heaviest on top.
    pub fn starts_with_largest(self) -> bool {
        matches!(self, SortKey::Cpu | SortKey::Memory)
    }
}

impl App {
    /// Puts what matches the filter in order, under headers if that is by project.
    pub(super) fn arrange(&mut self) {
        let f = self.filter.trim().to_lowercase();
        let mut entries = pair(&self.conns);
        entries.retain(|e| f.is_empty() || self.sockets(*e).any(|c| match_filter(c, &f)));
        entries.retain(|e| !self.network_only || self.reach(*e) > Some(Reach::Localhost));
        let cpu = |c: &Conn| c.load.and_then(|load| load.cpu_percent);
        let memory = |c: &Conn| c.load.map(|load| load.memory_bytes);
        entries.sort_by(|a, b| {
            let (a, b) = (&self.conns[a.first], &self.conns[b.first]);
            let ord = match self.sort_key {
                SortKey::Project | SortKey::Port => Ordering::Equal,
                SortKey::Cpu => cpu(b).cmp(&cpu(a)),
                SortKey::Memory => memory(b).cmp(&memory(a)),
                SortKey::Proto => a.proto.cmp(b.proto),
                SortKey::State => a.state.cmp(&b.state),
                SortKey::Pid => a.pid.cmp(&b.pid),
                SortKey::Process => a.process.to_lowercase().cmp(&b.process.to_lowercase()),
                SortKey::User => a.user.cmp(&b.user),
            };
            // Rows that are equal so far must not change places with every scan.
            let ord = ord.then_with(|| address(a).cmp(&address(b)));
            if self.sort_reverse {
                ord.reverse()
            } else {
                ord
            }
        });
        self.matches = entries.len();
        self.lines = if self.sort_key == SortKey::Project {
            self.group(entries)
        } else {
            entries.into_iter().map(Line::Entry).collect()
        };
    }
}

fn address(c: &Conn) -> (u16, &str, Option<u32>, &str, &str) {
    (c.port, c.proto, c.pid, &c.local, &c.remote)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::conn::sample::{listener, load};

    /// The ports on the list, without the headers.
    fn ports(app: &App) -> Vec<u16> {
        let port = |line: &Line| match line {
            Line::Header(_) => None,
            Line::Entry(entry) => Some(app.conns[entry.first].port),
        };
        app.lines.iter().filter_map(port).collect()
    }

    #[test]
    fn default_sort_groups_by_workspace_then_port() {
        let mut app = App::new();
        app.conns = vec![
            listener(5000, Some("apps/tea"), "api", "Express"),
            listener(80, None, "", ""),
            listener(4000, Some("apps/shop"), "api", "Express"),
            listener(3000, Some("apps/tea"), "storefront", "Next.js"),
        ];
        app.apply_filter_and_sort();
        assert_eq!(ports(&app), [4000, 3000, 5000, 80]);
        assert_eq!((app.lines.len(), app.matches), (7, 4));
    }

    #[test]
    fn other_orders_have_no_headers_and_settle_ties_by_port() {
        let mut app = App::new();
        app.conns = vec![
            listener(5000, Some("apps/tea"), "api", "Express"),
            listener(80, None, "", ""),
            listener(4000, Some("apps/shop"), "api", "Express"),
        ];
        (app.conns[0].pid, app.conns[1].process) = (Some(7), "Caddy".into());
        for (key, order) in [
            (SortKey::Port, [80, 4000, 5000]),
            (SortKey::Proto, [80, 4000, 5000]),
            (SortKey::Pid, [80, 4000, 5000]),
            (SortKey::Process, [80, 4000, 5000]),
        ] {
            (app.sort_key, app.sort_reverse) = (key, false);
            app.apply_filter_and_sort();
            assert_eq!(ports(&app), order, "{key:?}");
            assert_eq!(app.lines.len(), 3);
            app.sort_reverse = true;
            app.apply_filter_and_sort();
            assert!(ports(&app).iter().rev().eq(&order), "{key:?}");
        }
    }

    #[test]
    fn the_heaviest_comes_first_and_whoever_is_not_known_last() {
        let mut app = App::new();
        app.conns = [
            (80, None),
            (5000, load(90, Some(120), 1)),
            (4000, load(480, None, 5)),
            (3000, load(90, Some(0), 1)),
            (2000, load(90, Some(0), 2)),
        ]
        .map(|(port, load)| {
            let mut c = listener(port, Some("/work/shop"), "", "");
            c.load = load;
            c
        })
        .into();
        for (key, order) in [
            (SortKey::Cpu, [5000, 2000, 3000, 80, 4000]),
            (SortKey::Memory, [4000, 2000, 3000, 5000, 80]),
        ] {
            (app.sort_key, app.sort_reverse) = (key, false);
            app.apply_filter_and_sort();
            assert_eq!(ports(&app), order, "{key:?}");
            assert_eq!(app.lines.len(), 5, "there are no headers");
            app.sort_reverse = true;
            app.apply_filter_and_sort();
            assert!(ports(&app).iter().rev().eq(&order), "{key:?}");
        }
        let mut key = SortKey::Project;
        let labels = SortKey::ALL.map(|_| {
            key = key.next();
            key.label()
        });
        assert_eq!(labels[..3], ["port", "cpu", "memory"]);
        assert_eq!(key, SortKey::Project);
    }

    #[test]
    fn filters_match_project_framework_and_unknown_owner_fields() {
        let mut app = App::new();
        app.conns = vec![
            listener(5123, Some("apps/tea"), "Storefront", "Next.js"),
            listener(5432, None, "", ""),
        ];
        app.conns[1].process = "custom-daemon".into();
        for (query, expected) in [
            ("NEXT.JS", 5123),
            ("storefront", 5123),
            ("tea", 5123),
            ("postgres", 5432),
            ("custom-daemon", 5432),
        ] {
            app.filter = query.into();
            app.apply_filter_and_sort();
            assert_eq!(ports(&app), [expected], "filter {query}");
        }
    }
}
