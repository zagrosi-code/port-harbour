//! Application state.

mod rows;
mod selection;
mod stats;

use std::collections::VecDeque;
use std::time::Instant;

use ratatui::widgets::TableState;

use crate::scan::{Conn, Scanner};

pub use rows::SortKey;
pub use stats::ProcAgg;
use stats::HISTORY_LEN;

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

    pub fn owns_forward(&self, pid: u32) -> bool {
        self.conns
            .iter()
            .any(|c| c.pid == Some(pid) && c.forward.is_some())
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::filter::match_filter;
    use crate::scan::sample::listener;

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
    fn interval_controls_accept_the_full_cli_range() {
        let mut app = App::new();
        app.interval_ms = u64::MAX;
        app.slower();
        assert_eq!(app.interval_ms, 10_000);
    }
}
