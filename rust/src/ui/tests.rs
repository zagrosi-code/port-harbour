//! What the screen shows.

mod names;

use super::*;
use crate::app::ProcAgg;
use crate::forward::Forward;
use crate::scan::sample::listener;
use crate::terminate::KillTarget;
use ratatui::backend::TestBackend;
use ratatui::buffer::{Buffer, Cell};
use ratatui::Terminal;

fn harbour() -> App {
    let mut web = listener(3000, Some("/work/shop"), "storefront", "Next.js");
    (web.pid, web.clients, web.user) = (Some(4101), Some(2), "dev".into());
    let mut api = listener(8000, Some("/work/shop"), "", "");
    (api.pid, api.clients) = (Some(4102), Some(0));
    let mut tunnel = listener(8080, None, "", "");
    (tunnel.pid, tunnel.process) = (Some(71), "ssh".into());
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
    hidden.process = "?".into();

    let mut app = App::new();
    app.conns = vec![hidden, open, names, socks, tunnel, api, web];
    app.apply_filter_and_sort();
    (app.tcp_count, app.udp_count, app.listen_count) = (6, 1, 6);
    (app.estab_count, app.ipv6_count, app.peak_total) = (1, 1, 9);
    app.hist_total.extend([1, 4, 9, 7]);
    (app.last_scan_ms, app.scan_at) = (42, None);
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

#[test]
fn wide_screen_shows_every_panel_and_column() {
    let mut app = harbour();
    app.listening_only = false;
    app.top_procs = [("node", 4), ("a-long-process-name", 1)]
        .map(|(name, count)| ProcAgg {
            name: name.into(),
            count,
        })
        .to_vec();
    let expected = "
                                                 █▀█ █▀█ █▀█ ▀█▀   █ █ █ ▀█
                                                 █▀▀ █▄█ █▀▄  █    ▀▄▀ █ █▄

                                                   ░▒▓ live port radar ▓▒░

 ◢ LIVE 1000ms  scope=ALL  sort=project ▲  rows=7  scan  42ms
╔ STATS ═══════════════════════╗╔ HISTORY ═════════════════════════════════════════╗╔ TOP PROCS ═══════════════════════════╗
║TOTAL     7   PEAK 9          ║║now 7  max 9  span 4s                             ║║node       ██████████████████   4     ║
║TCP       6   UDP  1          ║║  █                                               ║║a-long-pr… █████                1     ║
║LISTEN    6   EST  1          ║║  █▅                                              ║║                                      ║
║PROCS     2   IPv6 1          ║║  ██                                              ║║                                      ║
║                              ║║ ▅██                                              ║║                                      ║
║                              ║║ ███                                              ║║                                      ║
║                              ║║▅███                                              ║║                                      ║
╚══════════════════════════════╝╚══════════════════════════════════════════════════╝╚══════════════════════════════════════╝
╔ PORTS ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════╗
║    PORT  SERVICE / HINT PROJECT / PROCESS   PROTO STATE        PID     USER       LOCAL               REMOTE             ║
║▾ shop  2 listeners                                                                                                       ║
║▶ ● 3000  Next.js        storefront · node   TCP   LISTEN 2     4101    dev        127.0.0.1:3000      *:*                ║
║  ● 8000  ~HTTP-dev      node                TCP   LISTEN idle  4102    ?          127.0.0.1:8000      *:*                ║
║▾ No project  4 listeners, 1 connection                                                                                   ║
║  ◆ 443   ~HTTPS         ?                   TCP   LISTEN       ·       ?          127.0.0.1:443       *:*                ║
║  ● 1080  socks fwd      ssh                 TCP   LISTEN       71      ?          127.0.0.1:1080      *:*                ║
║  ● 5353  ·              name-responder-hel… UDP6  LISTEN       ·       _nameresp… *:5353              *:*                ║
║  ● 8080  ssh→80         ssh                 TCP   LISTEN       71      ?          127.0.0.1:8080      *:*                ║
║  ○ 52011 ·              node                TCP   ESTABLISHED  ·       ?          127.0.0.1:52011     192.0.2.7:443      ║
╚══════════════════════════════════════════════════════════════════════════════════════════════════════════════ /work/shop ╝
◆ sys<1024  ● reg<49152  ○ dyn≥49152  │  ? help  k kill  / filter  s sort  a scope  p pause  q quit";
    let drawn = text(&screen(&mut app, 124, 28));
    for (row, line) in expected.lines().skip(1).enumerate() {
        assert_eq!(drawn[row], line, "row {row}");
    }
    assert_eq!(drawn.len(), expected.lines().count() - 1);
}

#[test]
fn narrow_tables_keep_the_owner_columns() {
    let mut app = harbour();
    (app.show_banner, app.show_stats) = (false, false);
    for (width, header, row) in [
        (
            90,
            "║    PORT  SERVICE / HINT PROJECT / PROCESS                    PROTO STATE        PID ",
            "║▶ ● 3000  Next.js        storefront · node                    TCP   LISTEN 2     4101 ",
        ),
        (
            60,
            "║    PORT  SERVICE / HINT PROJECT / PROCESS                ║",
            "║▶ ● 3000  Next.js        storefront · node                ║",
        ),
        (
            30,
            "║    PORT  SERVICE / PROJECT ║",
            "║▶ ● 3000  Next.js   storefr…║",
        ),
    ] {
        let drawn = text(&screen(&mut app, width, 14));
        assert!(drawn[0].starts_with(" ◢ LIVE 1000ms"), "{drawn:?}");
        assert!(drawn[2].starts_with(header), "{:?}", drawn[2]);
        assert!(drawn[4].starts_with(row), "{:?}", drawn[4]);
    }
}

#[test]
fn bar_and_filter_box_follow_the_state() {
    let mut app = harbour();
    (app.show_banner, app.show_stats) = (false, false);
    (app.paused, app.listening_only, app.sort_reverse) = (true, false, true);
    (app.filter_mode, app.filter) = (true, "tea".into());
    let drawn = text(&screen(&mut app, 90, 14));
    assert_eq!(
        drawn[0],
        " ◼ PAUSED  scope=ALL  sort=project ▼  rows=7  scan  42ms  filter='tea'"
    );
    assert!(drawn[1].starts_with("╔  FILTER (Esc to clear, Enter to apply)  ═"));
    assert!(drawn[2].starts_with("║▶ tea▌ "));
    app.filter_mode = false;
    let drawn = text(&screen(&mut app, 90, 14));
    assert!(drawn[1].starts_with("╔  FILTER  ═"));
    assert!(drawn[2].starts_with("║▶ tea "));
}

#[test]
fn prompts_and_notices_cover_the_table() {
    let mut app = harbour();
    app.confirm_kill = Some(KillTarget {
        start_time: 1,
        pid: 4101,
        name: "node".into(),
        port: 3000,
    });
    app.set_toast("copied".into());
    let drawn = text(&screen(&mut app, 90, 34)).join("\n");
    let signal = if cfg!(windows) {
        "Force terminate → PID 4101 (node)"
    } else {
        "SIGTERM → PID 4101 (node)"
    };
    for part in [
        "╔ ⚠  KILL PROCESS ═",
        signal,
        "holding port 3000",
        "[Y] confirm   [N/Esc] cancel",
        "╭────────╮",
        "│ copied │",
    ] {
        assert!(drawn.contains(part), "{part} in\n{drawn}");
    }
    app.confirm_kill = None;
    app.show_help = true;
    let drawn = text(&screen(&mut app, 90, 40)).join("\n");
    for part in [
        "╔ ░▒▓ HELP ▓▒░ ═",
        "║Navigation",
        "║  ↓/j       row down",
        "║  Esc       exit filter / close modal",
        "║  q         quit",
    ] {
        assert!(drawn.contains(part), "{part} in\n{drawn}");
    }
}

#[test]
fn colours_mark_the_port_range_state_and_selection() {
    let mut app = harbour();
    (app.show_banner, app.show_stats) = (false, false);
    let drawn = screen(&mut app, 124, 14);
    // Below the bar, the border, the titles and the header of the project.
    for (y, sign, port, state) in [
        (4, "●", p::BG, p::BG),
        (5, "●", p::NEON_YELLOW, p::NEON_GREEN),
        (7, "◆", p::NEON_RED, p::NEON_GREEN),
        (11, "○", p::NEON_GREEN, p::NEON_CYAN),
    ] {
        let (first, second) = (&drawn[(3, y)], &drawn[(60, y)]);
        assert_eq!(
            (first.symbol(), first.fg, second.fg),
            (sign, port, state),
            "{y}"
        );
    }
    assert_eq!((drawn[(3, 4)].bg, drawn[(3, 5)].bg), (p::FRAME, p::PANEL));
}

#[test]
fn a_project_has_one_header_and_no_row_repeats_its_name() {
    let mut app = harbour();
    (app.show_banner, app.show_stats) = (false, false);
    let drawn = text(&screen(&mut app, 80, 24));
    let headers: Vec<_> = drawn.iter().filter(|line| line.contains('▾')).collect();
    assert_eq!(headers.len(), 2, "{drawn:#?}");
    assert!(
        headers[0].starts_with("║▾ shop  2 listeners "),
        "{headers:?}"
    );
}
