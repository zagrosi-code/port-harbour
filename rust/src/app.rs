//! Application state.

use std::collections::{HashMap, VecDeque};
use std::time::Instant;

use ratatui::widgets::TableState;

use crate::scan::{Conn, Scanner};

pub const HISTORY_LEN: usize = 240;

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

#[derive(Clone, Debug)]
pub struct ProcAgg {
    pub name: String,
    pub count: usize,
}

pub struct App {
    pub scanner: Scanner,
    pub conns: Vec<Conn>,
    pub filtered: Vec<usize>,

    pub paused: bool,
    pub listening_only: bool,
    pub show_stats: bool,
    pub show_banner: bool,
    pub show_help: bool,
    pub filter_mode: bool,
    pub filter: String,
    pub sort_key: SortKey,
    pub sort_reverse: bool,

    pub interval_ms: u64,
    pub last_scan_ms: u128,

    pub table_state: TableState,

    pub hist_total: VecDeque<u64>,
    pub peak_total: u64,

    pub top_procs: Vec<ProcAgg>,
    pub tcp_count: usize,
    pub udp_count: usize,
    pub listen_count: usize,
    pub estab_count: usize,
    pub ipv6_count: usize,

    pub confirm_kill: Option<KillTarget>,
    pub toast: Option<(String, Instant)>,
    pub should_quit: bool,
    pub tick: u64,
}

#[derive(Clone, Debug)]
pub struct KillTarget {
    pub start_time: u64,
    pub pid: u32,
    pub name: String,
    pub port: u16,
}

impl App {
    pub fn new() -> Self {
        let mut table_state = TableState::default();
        table_state.select(Some(0));
        Self {
            scanner: Scanner::new(),
            conns: Vec::new(),
            filtered: Vec::new(),
            paused: false,
            listening_only: true,
            show_stats: true,
            show_banner: true,
            show_help: false,
            filter_mode: false,
            filter: String::new(),
            sort_key: SortKey::Project,
            sort_reverse: false,
            interval_ms: 1000,
            last_scan_ms: 0,
            table_state,
            hist_total: VecDeque::with_capacity(HISTORY_LEN),
            peak_total: 0,
            top_procs: Vec::new(),
            tcp_count: 0,
            udp_count: 0,
            listen_count: 0,
            estab_count: 0,
            ipv6_count: 0,
            confirm_kill: None,
            toast: None,
            should_quit: false,
            tick: 0,
        }
    }

    pub fn tick(&mut self) {
        if self.paused {
            return;
        }
        let start = Instant::now();
        match self.scanner.scan(self.listening_only) {
            Ok(conns) => {
                self.last_scan_ms = start.elapsed().as_millis();
                self.replace_connections(conns);
            }
            Err(e) => {
                self.set_toast(format!("scan error: {e}"));
            }
        }
        self.tick += 1;
    }

    fn replace_connections(&mut self, conns: Vec<Conn>) {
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

    fn recompute_aggregates(&mut self) {
        self.tcp_count = 0;
        self.udp_count = 0;
        self.listen_count = 0;
        self.estab_count = 0;
        self.ipv6_count = 0;
        let mut bag = HashMap::new();
        for c in &self.conns {
            self.tcp_count += usize::from(c.proto == "TCP");
            self.udp_count += usize::from(c.proto == "UDP");
            self.listen_count += usize::from(c.state == "LISTEN");
            self.estab_count += usize::from(c.state == "ESTABLISHED");
            self.ipv6_count += usize::from(c.ipv6);
            *bag.entry(c.process.as_str()).or_insert(0) += 1;
        }
        let total = self.conns.len() as u64;
        push_bounded(&mut self.hist_total, total);
        self.peak_total = self.peak_total.max(total);

        let mut top: Vec<ProcAgg> = bag
            .into_iter()
            .map(|(name, count)| ProcAgg {
                name: name.to_owned(),
                count,
            })
            .collect();
        top.sort_by(|a, b| b.count.cmp(&a.count).then(a.name.cmp(&b.name)));
        top.truncate(5);
        self.top_procs = top;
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

    pub fn owns_forward(&self, pid: u32) -> bool {
        self.conns
            .iter()
            .any(|c| c.pid == Some(pid) && c.forward.is_some())
    }

    pub fn selected_conn(&self) -> Option<&Conn> {
        let i = self.table_state.selected()?;
        let real = self.filtered.get(i)?;
        self.conns.get(*real)
    }

    pub fn cursor_down(&mut self) {
        if self.filtered.is_empty() {
            return;
        }
        let i = self
            .table_state
            .selected()
            .map(|i| (i + 1).min(self.filtered.len() - 1))
            .unwrap_or(0);
        self.table_state.select(Some(i));
    }

    pub fn cursor_up(&mut self) {
        if self.filtered.is_empty() {
            return;
        }
        let i = self
            .table_state
            .selected()
            .map(|i| i.saturating_sub(1))
            .unwrap_or(0);
        self.table_state.select(Some(i));
    }

    pub fn cursor_page(&mut self, delta: isize, page: usize) {
        if self.filtered.is_empty() {
            return;
        }
        let len = self.filtered.len();
        let cur = self.table_state.selected().unwrap_or(0) as isize;
        let next = (cur + delta * page as isize).clamp(0, len as isize - 1) as usize;
        self.table_state.select(Some(next));
    }

    pub fn cursor_home(&mut self) {
        if !self.filtered.is_empty() {
            self.table_state.select(Some(0));
        }
    }
    pub fn cursor_end(&mut self) {
        if !self.filtered.is_empty() {
            self.table_state.select(Some(self.filtered.len() - 1));
        }
    }

    pub fn set_toast(&mut self, s: String) {
        self.toast = Some((s, Instant::now()));
    }

    pub fn toast_active(&self) -> Option<&str> {
        match &self.toast {
            Some((s, t)) if t.elapsed().as_secs() < 4 => Some(s.as_str()),
            _ => None,
        }
    }

    pub fn faster(&mut self) {
        self.interval_ms = self.interval_ms.saturating_sub(250).max(250);
    }
    pub fn slower(&mut self) {
        self.interval_ms = self.interval_ms.saturating_add(250).min(10_000);
    }
}

fn push_bounded(v: &mut VecDeque<u64>, x: u64) {
    if v.len() == HISTORY_LEN {
        v.pop_front();
    }
    v.push_back(x);
}

fn match_filter(c: &Conn, f: &str) -> bool {
    c.process.to_lowercase().contains(f)
        || c.port.to_string().contains(f)
        || c.forward.is_some_and(|route| {
            "forward".contains(f)
                || route.kind.contains(f)
                || route
                    .target_port
                    .is_some_and(|port| port.to_string().contains(f))
        })
        || c.clients
            .is_some_and(|n| (if n == 0 { "idle" } else { "connected" }).contains(f))
        || c.proto.to_lowercase().contains(f)
        || c.state.to_lowercase().contains(f)
        || c.user.to_lowercase().contains(f)
        || c.local.to_lowercase().contains(f)
        || c.remote.to_lowercase().contains(f)
        || c.identity
            .project
            .as_deref()
            .is_some_and(|s| s.to_lowercase().contains(f))
        || c.identity
            .project_root
            .as_deref()
            .and_then(|root| root.to_str())
            .is_some_and(|s| s.to_lowercase().contains(f))
        || c.identity
            .framework
            .unwrap_or(c.service)
            .to_lowercase()
            .contains(f)
        || c.pid.map(|p| p.to_string().contains(f)).unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::detect::Identity;
    use crate::scan::well_known;

    fn listener(port: u16, root: Option<&str>, project: &str, framework: &'static str) -> Conn {
        Conn {
            port,
            proto: "TCP",
            state: "LISTEN".into(),
            pid: None,
            process: "node".into(),
            user: "?".into(),
            local: format!("127.0.0.1:{port}"),
            remote: "*:*".into(),
            service: well_known(port),
            ipv6: false,
            clients: None,
            forward: None,
            identity: Identity {
                project_root: root.map(Into::into),
                project: (!project.is_empty()).then(|| project.to_owned()),
                framework: (!framework.is_empty()).then_some(framework),
            },
        }
    }

    #[test]
    fn shared_forward_remains_protected_when_filtered_out() {
        let mut app = App::new();
        let mut c = listener(9000, None, "", "");
        c.pid = Some(71);
        c.clients = Some(0);
        c.forward = Some(crate::forward::Forward {
            kind: "ssh",
            target_port: Some(37700),
        });
        for word in ["idle", "forward", "37700"] {
            assert!(match_filter(&c, word));
        }
        assert!(!match_filter(&c, "connected"));
        app.replace_connections(vec![c]);
        app.filter = "other".into();
        app.apply_filter_and_sort();
        assert!(app.filtered.is_empty());
        assert!(app.owns_forward(71));
        assert!(!app.owns_forward(70));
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
    fn selection_follows_socket_across_sort_changes() {
        let mut app = App::new();
        app.conns = vec![
            listener(80, None, "", ""),
            listener(3000, Some("web"), "site", "Vite"),
        ];
        app.apply_filter_and_sort();
        assert_eq!(app.selected_conn().unwrap().port, 3000);
        app.sort_key = SortKey::Port;
        app.apply_filter_and_sort();
        assert_eq!(app.selected_conn().unwrap().port, 3000);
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

    #[test]
    fn interval_controls_accept_the_full_cli_range() {
        let mut app = App::new();
        app.interval_ms = u64::MAX;
        app.slower();
        assert_eq!(app.interval_ms, 10_000);
    }

    #[test]
    fn aggregate_counts_and_history_follow_whole_snapshots() {
        let mut app = App::new();
        let mut udp = listener(53, None, "", "");
        udp.proto = "UDP";
        udp.ipv6 = true;
        udp.process = "dns".into();
        let mut client = listener(443, None, "", "");
        client.state = "ESTABLISHED".into();
        app.conns = vec![udp, client, listener(80, None, "", "")];
        app.recompute_aggregates();
        assert_eq!(
            (
                app.tcp_count,
                app.udp_count,
                app.listen_count,
                app.estab_count,
                app.ipv6_count
            ),
            (2, 1, 2, 1, 1)
        );
        assert_eq!(
            app.top_procs
                .iter()
                .map(|p| (p.name.as_str(), p.count))
                .collect::<Vec<_>>(),
            [("node", 2), ("dns", 1)]
        );
        app.conns.clear();
        for _ in 0..HISTORY_LEN {
            app.recompute_aggregates();
        }
        assert_eq!(app.peak_total, 3);
        assert_eq!(app.hist_total.len(), HISTORY_LEN);
        assert!(app.hist_total.iter().all(|n| *n == 0));
        assert!(app.top_procs.is_empty());
    }
}
