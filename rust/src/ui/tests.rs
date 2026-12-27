//! What the screen shows.

mod bar;
mod boxes;
mod colours;
mod expected;
mod history;
mod names;
mod screens;
mod states;

use super::*;
use crate::app::{Part, ProcAgg, Show, SortKey};
use crate::conn::sample::{listener, load, public};
use crate::forward::Forward;
use crate::terminate::KillTarget;
use ratatui::backend::TestBackend;
use ratatui::buffer::{Buffer, Cell};
use ratatui::Terminal;

fn harbour() -> App {
    let mut web = listener(3000, Some("/work/shop"), "storefront", "Next.js");
    (web.pid, web.clients, web.user) = (Some(4101), Some(2), "dev".into());
    (web.opening, web.load) = (public("ngrok"), load(1_400, Some(120), 5));
    let mut api = listener(8000, Some("/work/shop"), "", "");
    (api.pid, api.clients, api.load) = (Some(4102), Some(0), load(60, Some(0), 1));
    let mut tunnel = listener(8080, None, "", "");
    (tunnel.pid, tunnel.process, tunnel.load) = (Some(71), "ssh".into(), load(9, None, 1));
    tunnel.forward = Some(Forward {
        kind: "ssh",
        target_port: Some(80),
    });
    let mut socks = tunnel.clone();
    (socks.port, socks.local) = (1080, "127.0.0.1:1080".into());
    socks.forward = Some(Forward {
        kind: "socks",
        target_port: None,
    });
    let mut names = listener(5353, None, "", "");
    (names.proto, names.ipv6, names.local) = ("UDP", true, "*:5353".into());
    (names.process, names.user) = ("name-responder-helper".into(), "_nameresponder".into());
    let mut open = listener(52011, None, "", "");
    (open.state, open.remote) = ("ESTABLISHED".into(), "192.0.2.7:443".into());
    let mut hidden = listener(443, None, "", "");
    (hidden.process, hidden.local) = ("?".into(), "*:443".into());

    let mut app = App::new();
    app.conns = vec![hidden, open, names, socks, tunnel, api, web];
    app.apply_filter_and_sort();
    (app.tcp_count, app.udp_count, app.listen_count) = (6, 1, 6);
    (app.estab_count, app.ipv6_count, app.peak_total) = (1, 1, 9);
    app.proc_count = 4;
    app.scanned_at = 1_760_000_000_000;
    let past = [(4000, 1), (3000, 4), (1000, 9), (0, 7)];
    let past = past.map(|(ago, total)| (app.scanned_at - ago, total));
    app.hist_total.extend(past);
    (app.last_scan_ms, app.scan_at) = (42, None);
    // This computer may have no desktop, and this build no clipboard.
    (app.desktop.obstacle, app.desktop.no_clipboard) = (None, None);
    app
}

pub fn screen(app: &mut App, width: u16, height: u16) -> Buffer {
    let mut terminal = Terminal::new(TestBackend::new(width, height)).unwrap();
    terminal.draw(|f| draw(f, app)).unwrap();
    terminal.backend().buffer().clone()
}

/// The lines as a terminal shows them. Every one has to fill its row exactly.
pub fn text(buffer: &Buffer) -> Vec<String> {
    let rows = buffer.content.chunks(buffer.area.width.into());
    rows.map(|row| {
        let mut line = String::new();
        let mut cells = row.iter().map(Cell::symbol);
        while let Some(symbol) = cells.next() {
            line.push_str(symbol);
            // A wide character covers the cell after it, so nothing may be in there.
            for _ in 1..text::width(symbol) {
                assert_eq!(cells.next(), Some(" "), "after {line}");
            }
        }
        assert_eq!(text::width(&line), row.len(), "{line}");
        line.trim_end().to_owned()
    })
    .collect()
}
