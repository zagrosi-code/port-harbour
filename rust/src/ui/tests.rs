//! What the screen shows.

mod bar;
mod boxes;
mod expected;
mod history;
mod names;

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

#[test]
fn wide_screen_shows_every_panel_and_column() {
    let mut app = harbour();
    app.listening_only = false;
    app.parts[Part::Details as usize] = Show::Never;
    app.top_procs = [("node", 4), ("a-long-process-name", 1)]
        .map(|(name, count)| ProcAgg {
            name: name.into(),
            count,
        })
        .to_vec();
    let expected = "
                                                █▀█ █▀█ █▀█ ▀█▀   █ █ ▄▀▄ █▀█ █▀▄ █▀█ █ █ █▀█
                                                █▀▀ █▄█ █▀▄  █    █▀█ █▀█ █▀▄ █▄█ █▄█ █▄█ █▀▄

                                                           ░▒▓ live port radar ▓▒░

 ◢ LIVE 1000ms  scope=ALL  sort=project ▲  rows=7  scan   42ms
╔ STATS ═══════════════════════╗╔ HISTORY ═════════════════════════════════════════════════════════╗╔ TOP PROCS ═══════════════════════════╗
║TOTAL     7   PEAK 9          ║║now 7  max 9  span 4s                                             ║║node       ██████████████████   4     ║
║TCP       6   UDP  1          ║║  █                                                               ║║a-long-pr… █████                1     ║
║LISTEN    6   EST  1          ║║  █▅                                                              ║║                                      ║
║PROCS     4   IPv6 1          ║║  ██                                                              ║║                                      ║
║                              ║║ ▅██                                                              ║║                                      ║
║                              ║║ ███                                                              ║║                                      ║
║                              ║║▅███                                                              ║║                                      ║
╚══════════════════════════════╝╚══════════════════════════════════════════════════════════════════╝╚══════════════════════════════════════╝
╔ PORTS ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════╗
║    PORT  SERVICE / HINT PROJECT / PROCESS REACH       CPU  MEMORY STATE       PROTO PID     USER       LOCAL            REMOTE           ║
║▾ shop  2 listeners                                                                                                                       ║
║▶ ● 3000  Next.js        storefront · node Internet   120%   1.4GB LISTEN 2    TCP   4101    dev        127.0.0.1:3000   *:*              ║
║  ● 8000  ~HTTP-dev      node              Localhost    0%    60MB LISTEN idle TCP   4102    ?          127.0.0.1:8000   *:*              ║
║▾ No project  4 listeners, 1 connection                                                                                                   ║
║  ◆ 443   ~HTTPS         ?                 Network       ·       · LISTEN      TCP   ·       ?          *:443            *:*              ║
║  ● 1080  socks fwd      ssh               Localhost     ·     9MB LISTEN      TCP   71      ?          127.0.0.1:1080   *:*              ║
║  ● 5353  ·              name-responder-h… ·             ·       · LISTEN      UDP6  ·       _nameresp… *:5353           *:*              ║
║  ● 8080  ssh→80         ssh               Localhost     ·     9MB LISTEN      TCP   71      ?          127.0.0.1:8080   *:*              ║
║  ○ 52011 ·              node              ·             ·       · ESTABLISHED TCP   ·       ?          127.0.0.1:52011  192.0.2.7:443    ║
║                                                                                                                                          ║
║                                                                                                                                          ║
║                                                                                                                                          ║
║                                                                                                                                          ║
╚══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════ /work/shop ╝";
    let drawn = text(&screen(&mut app, 140, 32));
    for (row, line) in expected.lines().skip(1).enumerate() {
        assert_eq!(drawn[row], line, "row {row}");
    }
    assert!(drawn[expected.lines().count() - 1].starts_with(" ? help  o open"));
}

#[test]
fn narrow_tables_keep_the_owner_columns() {
    let mut app = harbour();
    app.parts = [Show::Never; 3];
    for (width, header, row) in [
        (
            80,
            "║    PORT  SERVICE / HINT PROJECT / PROCESS REACH       CPU  MEMORY STATE      ║",
            "║▶ ● 3000  Next.js        storefront · node Internet   120%   1.4GB LISTEN 2   ║",
        ),
        (
            70,
            "║    PORT  SERVICE / HINT PROJECT / PROCESS   REACH       CPU  MEMORY║",
            "║▶ ● 3000  Next.js        storefront · node   Internet   120%   1.4GB║",
        ),
        (
            60,
            "║    PORT  SERVICE / HINT PROJECT / PROCESS REACH       CPU║",
            "║▶ ● 3000  Next.js        storefront · node Internet   120%║",
        ),
        (
            50,
            "║    PORT  SERVICE / HINT PROJECT       REACH    ║",
            "║▶ ● 3000  Next.js        store… · node Internet ║",
        ),
        (
            30,
            "║    PORT  SERVICE   PROJECT ║",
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
fn who_reaches_a_server_is_told_in_a_whole_word_or_not_at_all() {
    let mut app = harbour();
    (app.parts, app.has_colors) = ([Show::Never; 3], false);
    for width in 40..=130 {
        let drawn = text(&screen(&mut app, width, 14));
        for (row, word) in [
            (2, "REACH"),
            (4, "Internet"),
            (5, "Localhost"),
            (7, "Network"),
        ] {
            assert_eq!(
                drawn[row].contains(word),
                width >= 48,
                "{width}: {}",
                drawn[row]
            );
        }
    }
}

#[test]
fn bar_and_filter_box_follow_the_state() {
    let mut app = harbour();
    app.parts = [Show::Never; 3];
    (app.paused, app.listening_only, app.sort_reverse) = (true, false, true);
    (app.filter_mode, app.filter) = (true, "tea".into());
    let drawn = text(&screen(&mut app, 90, 14));
    assert_eq!(
        drawn[0],
        " ◼ PAUSED       scope=ALL  sort=project ▼  rows=7  scan   42ms  filter='tea'"
    );
    assert!(drawn[1].starts_with("╔  FILTER (Esc to clear, Enter to apply)  ═"));
    assert!(drawn[2].starts_with("║▶ tea▌ "));
    app.filter_mode = false;
    app.network_only = true;
    let drawn = text(&screen(&mut app, 90, 14));
    assert!(drawn[0].starts_with(" ◼ PAUSED       scope=NETWORK  sort=project ▼"));
    assert!(drawn[1].starts_with("╔  FILTER  ═"));
    assert!(drawn[2].starts_with("║▶ tea "));
}

#[test]
fn without_colors_signs_words_and_a_reversed_line_remain() {
    let mut app = harbour();
    app.has_colors = false;
    let drawn = screen(&mut app, 124, 24);
    let plain = |cell: &Cell| (cell.fg, cell.bg) == (Color::Reset, Color::Reset);
    assert!(drawn.content.iter().all(plain));
    let is_reversed = |y: u16| {
        let mut cells = (1..123).map(|x| drawn[(x, y)].modifier);
        cells.all(|modifier| modifier.contains(Modifier::REVERSED))
    };
    let reversed: Vec<_> = (0..24).filter(|&y| is_reversed(y)).collect();
    assert_eq!(reversed, [4]);
    let lines = text(&drawn);
    for (y, sign, state) in [
        (4, "▶ ● 3000", "LISTEN 2"),
        (5, "● 8000", "LISTEN idle"),
        (7, "◆ 443", "LISTEN "),
        (11, "○ 52011", "ESTABLISHED"),
    ] {
        assert!(
            lines[y].contains(sign) && lines[y].contains(state),
            "{}",
            lines[y]
        );
    }
}

#[test]
fn colours_mark_the_port_range_state_and_selection() {
    let mut app = harbour();
    app.parts = [Show::Never; 3];
    let drawn = screen(&mut app, 124, 14);
    // Below the bar, the border, the titles and the header of the project.
    for (y, sign, port, reach, state) in [
        (4, "●", p::BG, p::BG, p::BG),
        (5, "●", p::NEON_YELLOW, p::TEXT_DIM, p::NEON_GREEN),
        (7, "◆", p::NEON_RED, p::NEON_YELLOW, p::NEON_GREEN),
        (11, "○", p::NEON_GREEN, p::TEXT_DIM, p::NEON_CYAN),
    ] {
        let [first, second, third] = [3, 48, 72].map(|x| &drawn[(x, y)]);
        assert_eq!(
            (first.symbol(), first.fg, second.fg, third.fg),
            (sign, port, reach, state),
            "{y}"
        );
    }
    assert_eq!((drawn[(3, 4)].bg, drawn[(3, 5)].bg), (p::FRAME, p::PANEL));
    app.move_cursor(1);
    assert_eq!(screen(&mut app, 124, 14)[(48, 4)].fg, p::NEON_RED);
}

#[test]
fn a_project_has_one_header_and_no_row_repeats_its_name() {
    let mut app = harbour();
    app.parts = [Show::Never; 3];
    let drawn = text(&screen(&mut app, 80, 24));
    let headers: Vec<_> = drawn.iter().filter(|line| line.contains('▾')).collect();
    assert_eq!(headers.len(), 2, "{drawn:#?}");
    assert!(
        headers[0].starts_with("║▾ shop  2 listeners "),
        "{headers:?}"
    );
}

#[test]
fn five_projects_and_the_details_fit_80_by_24_also_while_filtering() {
    let mut app = App::new();
    app.conns = (0..5)
        .map(|i| listener(3000 + i, Some(&format!("/work/shop{i}")), "", "Vite"))
        .collect();
    for filter in ["", "shop"] {
        app.filter = filter.into();
        app.apply_filter_and_sort();
        let drawn = text(&screen(&mut app, 80, 24)).join("\n");
        for part in ["╠ DETAILS ═", "3000", "3001", "3002", "3003", "3004"] {
            assert!(drawn.contains(part), "{part} in\n{drawn}");
        }
    }
}
