//! Application state.

mod entries;
mod groups;
mod rows;
mod selection;
mod stats;

use std::collections::{HashMap, HashSet, VecDeque};
use std::time::{Duration, Instant};

use anyhow::Result;
use ratatui::layout::Rect;

use crate::conn::Conn;
use crate::desktop::Desktop;
use crate::expected::Report;
use crate::keys;
use crate::scans::{Running, Scan};
use crate::terminate::KillTarget;

pub use entries::Entry;
pub use groups::{plain_path, Group, Line, Project};
pub use rows::SortKey;
use selection::Target;
pub use stats::ProcAgg;
use stats::HISTORY_LEN;

/// A part of the window that can be hidden.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Part {
    Details,
    Totals,
    Banner,
}

/// When a part of the window is shown.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Show {
    Never,
    /// While it leaves enough room for the list.
    IfRoom,
    /// The user asked for it.
    Always,
}

pub struct App {
    pub conns: Vec<Conn>,
    /// When the last scan ended, in Unix milliseconds.
    pub scanned_at: u64,
    /// When the processes in `conns` started.
    pub starts: HashMap<u32, u64>,
    /// What the project that the view was started in expects.
    pub expected: Report,
    /// The list as it is shown, and how many of its rows match the filter.
    pub lines: Vec<Line>,
    pub matches: usize,
    /// The selected line, and the first one in view.
    pub cursor: usize,
    pub offset: usize,
    folded: HashSet<Project>,
    chosen: Option<Target>,
    /// Whether the cursor stays on the first line, whoever is there.
    stays_first: bool,
    /// When a scan last put another row under the cursor, unless the user has moved since.
    pub came_at: Option<Instant>,

    pub paused: bool,
    pub listening_only: bool,
    /// Shows only what others than this computer can reach.
    pub network_only: bool,
    /// By `Part`.
    pub parts: [Show; 3],
    pub show_help: bool,
    /// The first line of help in view.
    pub help_offset: usize,
    pub filter_mode: bool,
    pub filter: String,
    pub sort_key: SortKey,
    pub sort_reverse: bool,

    pub interval_ms: u64,
    pub last_scan_ms: u128,
    /// When the next scan is wanted, whatever the interval and also while paused.
    pub scan_at: Option<Instant>,
    pub running: Option<Running>,
    /// Why the last scan failed.
    pub failure: Option<String>,

    /// When each of the last scans ended, and how many sockets it found.
    pub hist_total: VecDeque<(u64, u64)>,
    pub peak_total: u64,

    pub proc_count: usize,
    pub top_procs: Vec<ProcAgg>,
    pub tcp_count: usize,
    pub udp_count: usize,
    pub listen_count: usize,
    pub estab_count: usize,
    pub ipv6_count: usize,

    /// The whole window, as it was at the last drawing. Before the first one, this is what
    /// most of them have.
    pub window: Rect,
    /// Without them, signs and words have to do.
    pub has_colors: bool,
    pub desktop: Desktop,
    /// Reads every socket anew, before a process is stopped.
    pub look: fn() -> Result<Vec<Conn>>,
    pub confirm_kill: Option<KillTarget>,
    pub toast: Option<(String, Instant)>,
    pub should_quit: bool,
    pub tick: u64,
}

impl App {
    pub fn new() -> Self {
        Self {
            conns: Vec::new(),
            scanned_at: 0,
            starts: HashMap::new(),
            expected: Report::default(),
            lines: Vec::new(),
            matches: 0,
            cursor: 0,
            offset: 0,
            folded: HashSet::new(),
            chosen: None,
            stays_first: false,
            came_at: None,
            paused: false,
            listening_only: true,
            network_only: false,
            parts: [Show::IfRoom; 3],
            show_help: false,
            help_offset: 0,
            filter_mode: false,
            filter: String::new(),
            sort_key: SortKey::Project,
            sort_reverse: false,
            interval_ms: 1000,
            last_scan_ms: 0,
            scan_at: Some(Instant::now()),
            running: None,
            failure: None,
            hist_total: VecDeque::with_capacity(HISTORY_LEN),
            peak_total: 0,
            proc_count: 0,
            top_procs: Vec::new(),
            tcp_count: 0,
            udp_count: 0,
            listen_count: 0,
            estab_count: 0,
            ipv6_count: 0,
            window: Rect::new(0, 0, 80, 24),
            has_colors: true,
            desktop: Desktop::new(),
            look: keys::look,
            confirm_kill: None,
            toast: None,
            should_quit: false,
            tick: 0,
        }
    }

    /// Asks for a scan, now or a little later.
    pub fn rescan(&mut self, after: Duration) {
        self.scan_at = Some(Instant::now() + after);
    }

    /// Takes over what a scan found. After a failed one the list stays as it was.
    pub fn show(&mut self, result: Result<Scan>) {
        match result {
            Ok(scan) => {
                self.failure = None;
                self.last_scan_ms = scan.took.as_millis();
                self.scanned_at = scan.ts;
                self.starts = scan.starts;
                // Each fault is told once, not with every scan.
                if scan.expected.fault != self.expected.fault {
                    if let Some(fault) = scan.expected.fault.clone() {
                        self.set_toast(fault);
                    }
                }
                self.expected = scan.expected;
                self.replace_connections(scan.conns);
            }
            Err(error) => self.failure = Some(format!("{error:#}")),
        }
        self.tick += 1;
    }

    pub fn set_toast(&mut self, s: String) {
        self.toast = Some((s, Instant::now()));
    }

    pub fn toast_active(&self) -> Option<&str> {
        self.toast_time_left()?;
        self.toast.as_ref().map(|(s, _)| s.as_str())
    }

    /// How long the notice stays on the screen, if there is one.
    pub fn toast_time_left(&self) -> Option<Duration> {
        let (text, since) = self.toast.as_ref()?;
        // Longer ones take longer to read.
        let stay =
            Duration::from_secs(text.chars().count() as u64 / 15).max(Duration::from_secs(4));
        let left = stay.saturating_sub(since.elapsed());
        (!left.is_zero()).then_some(left)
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
    use crate::conn::sample::listener;
    use crate::filter::match_filter;
    use crate::terminate::keeper_notice;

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
        assert!(app.lines.is_empty());
        assert!(keeper_notice(&app.conns, 71).is_some());
        assert_eq!(keeper_notice(&app.conns, 70), None);
    }

    #[test]
    fn interval_controls_accept_the_full_cli_range() {
        let mut app = App::new();
        app.interval_ms = u64::MAX;
        app.slower();
        assert_eq!(app.interval_ms, 10_000);
    }
}
