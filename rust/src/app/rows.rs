//! Which connections the table shows, and in what order.

use super::App;
use crate::filter::match_filter;
use crate::scan::Conn;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SortKey {
    Project,
    Port,
    Proto,
    State,
    Pid,
    Process,
    User,
}

impl SortKey {
    pub const ALL: [SortKey; 7] = [
        SortKey::Project,
        SortKey::Port,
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
}

impl App {
    pub(super) fn replace_connections(&mut self, conns: Vec<Conn>) {
        let selected = self.selected_conn().and_then(|old| {
            conns.iter().position(|c| {
                c.pid == old.pid
                    && c.proto == old.proto
                    && c.ipv6 == old.ipv6
                    && c.local == old.local
                    && c.remote == old.remote
            })
        });
        self.conns = conns;
        self.recompute_aggregates();
        self.filter_and_sort(selected);
    }

    pub fn apply_filter_and_sort(&mut self) {
        let selected = self
            .table_state
            .selected()
            .and_then(|row| self.filtered.get(row))
            .copied();
        self.filter_and_sort(selected);
    }

    fn filter_and_sort(&mut self, selected: Option<usize>) {
        let f = self.filter.trim().to_lowercase();
        let mut idx: Vec<usize> = if f.is_empty() {
            (0..self.conns.len()).collect()
        } else {
            self.conns
                .iter()
                .enumerate()
                .filter(|(_, c)| match_filter(c, &f))
                .map(|(i, _)| i)
                .collect()
        };

        idx.sort_by(|&a, &b| {
            let ca = &self.conns[a];
            let cb = &self.conns[b];
            let ord = match self.sort_key {
                SortKey::Project => match (&ca.identity.project_root, &cb.identity.project_root) {
                    (Some(a), Some(b)) => a.cmp(b).then_with(|| ca.port.cmp(&cb.port)),
                    (Some(_), None) => std::cmp::Ordering::Less,
                    (None, Some(_)) => std::cmp::Ordering::Greater,
                    (None, None) => ca.port.cmp(&cb.port),
                },
                SortKey::Port => ca.port.cmp(&cb.port),
                SortKey::Proto => ca.proto.cmp(cb.proto),
                SortKey::State => ca.state.cmp(&cb.state),
                SortKey::Pid => ca.pid.unwrap_or(0).cmp(&cb.pid.unwrap_or(0)),
                SortKey::Process => ca.process.to_lowercase().cmp(&cb.process.to_lowercase()),
                SortKey::User => ca.user.cmp(&cb.user),
            };
            if self.sort_reverse {
                ord.reverse()
            } else {
                ord
            }
        });

        self.filtered = idx;
        if self.filtered.is_empty() {
            self.table_state.select(None);
        } else {
            let row = selected
                .and_then(|i| self.filtered.iter().position(|&n| n == i))
                .unwrap_or_else(|| {
                    self.table_state
                        .selected()
                        .unwrap_or(0)
                        .min(self.filtered.len() - 1)
                });
            self.table_state.select(Some(row));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scan::sample::listener;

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
        assert_eq!(app.filtered, [2, 3, 0, 1]);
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
            ("NEXT.JS", 0),
            ("storefront", 0),
            ("tea", 0),
            ("postgres", 1),
            ("custom-daemon", 1),
        ] {
            app.filter = query.into();
            app.apply_filter_and_sort();
            assert_eq!(app.filtered, [expected], "filter {query}");
        }
    }

    #[test]
    fn refresh_keeps_the_selected_connection_and_clamps_a_disappeared_row() {
        let mut app = App::new();
        let a = listener(8000, None, "", "");
        let mut b = a.clone();
        b.remote = "127.0.0.1:1234".into();
        app.replace_connections(vec![a.clone(), b.clone()]);
        app.cursor_end();
        app.replace_connections(vec![b.clone(), a.clone()]);
        assert_eq!(app.selected_conn().unwrap().remote, b.remote);
        app.replace_connections(vec![a.clone()]);
        assert_eq!(app.selected_conn().unwrap().remote, a.remote);
        app.replace_connections(vec![]);
        assert!(app.selected_conn().is_none());
    }
}
