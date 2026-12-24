//! Rendering. Retro neon pixel-art look.

mod bars;
mod modal;
mod palette;
mod stats;
mod table;

use ratatui::layout::{Constraint, Direction, Layout};
use ratatui::style::{Style, Stylize};
use ratatui::text::Span;
use ratatui::widgets::{Block, BorderType, Borders};
use ratatui::Frame;

use crate::app::App;
use palette as p;

pub fn draw(f: &mut Frame, app: &mut App) {
    let bg = Block::new().style(Style::default().bg(p::BG).fg(p::TEXT));
    f.render_widget(bg, f.area());

    let banner_h: u16 = if app.show_banner { 5 } else { 0 };
    let stats_h: u16 = if app.show_stats { 9 } else { 0 };
    let filter_h: u16 = if app.filter_mode || !app.filter.is_empty() {
        3
    } else {
        0
    };

    let chunks = Layout::default()
        .direction(Direction::Vertical)
        .constraints([
            Constraint::Length(banner_h),
            Constraint::Length(1),
            Constraint::Length(stats_h),
            Constraint::Length(filter_h),
            Constraint::Min(5),
            Constraint::Length(1),
        ])
        .split(f.area());

    if app.show_banner {
        bars::banner(f, chunks[0], app);
    }
    bars::state(f, chunks[1], app);
    if app.show_stats {
        stats::draw(f, chunks[2], app);
    }
    if filter_h > 0 {
        table::filter(f, chunks[3], app);
    }
    table::draw(f, chunks[4], app);
    bars::legend(f, chunks[5]);

    if let Some(target) = &app.confirm_kill {
        modal::kill(f, target);
    }
    if app.show_help {
        modal::help(f);
    }
    if let Some(msg) = app.toast_active() {
        modal::toast(f, msg);
    }
}

fn neon_block(title: &str, color: ratatui::style::Color) -> Block<'_> {
    Block::default()
        .borders(Borders::ALL)
        .border_type(BorderType::Double)
        .border_style(Style::default().fg(color))
        .style(Style::default().bg(p::PANEL).fg(p::TEXT))
        .title(Span::styled(
            format!(" {title} "),
            Style::default().fg(color).bold(),
        ))
}

fn truncate(s: &str, max: usize) -> String {
    if s.chars().count() <= max {
        s.to_string()
    } else {
        let mut out: String = s.chars().take(max.saturating_sub(1)).collect();
        out.push('…');
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::app::ProcAgg;
    use crate::forward::Forward;
    use crate::scan::sample::listener;
    use crate::terminate::KillTarget;
    use ratatui::backend::TestBackend;
    use ratatui::buffer::Buffer;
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
        app.table_state.select(Some(0));
        (app.tcp_count, app.udp_count, app.listen_count) = (6, 1, 6);
        (app.estab_count, app.ipv6_count, app.peak_total) = (1, 1, 9);
        app.hist_total.extend([1, 4, 9, 7]);
        app.last_scan_ms = 42;
        app
    }

    fn screen(app: &mut App, width: u16, height: u16) -> Buffer {
        let mut terminal = Terminal::new(TestBackend::new(width, height)).unwrap();
        terminal.draw(|f| draw(f, app)).unwrap();
        terminal.backend().buffer().clone()
    }

    fn text(buffer: &Buffer) -> Vec<String> {
        buffer
            .content
            .chunks(buffer.area.width.into())
            .map(|row| {
                let line: String = row.iter().map(|cell| cell.symbol()).collect();
                line.trim_end().to_owned()
            })
            .collect()
    }

    #[test]
    fn wide_screen_shows_every_panel_and_column() {
        let mut app = harbour();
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

 ◢ LIVE 1000ms  scope=LISTEN  sort=project ▲  rows=7  scan  42ms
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
║  PORT  SERVICE / HINT PROJECT / PROCESS  PROTO STATE        PID     USER       LOCAL                 REMOTE              ║
║▶ 3000  Next.js        storefront         TCP   LISTEN 2     4101    dev        127.0.0.1:3000        *:*                 ║
║                       node                                                                                               ║
║  8000  ~HTTP-dev      node               TCP   LISTEN idle  4102    ?          127.0.0.1:8000        *:*                 ║
║  443   ~HTTPS         ?                  TCP   LISTEN       ·       ?          127.0.0.1:443         *:*                 ║
║  1080  socks fwd      ssh                TCP   LISTEN       71      ?          127.0.0.1:1080        *:*                 ║
║  5353  ·              name-responder-he… UDP6  LISTEN       ·       _nameresp… *:5353                *:*                 ║
║  8080  ssh→80         ssh                TCP   LISTEN       71      ?          127.0.0.1:8080        *:*                 ║
║  52011 ·              node               TCP   ESTABLISHED  ·       ?          127.0.0.1:52011       192.0.2.7:443       ║
╚══════════════════════════════════════════════════════════════════════════════════════════════════════════════ /work/shop ╝
● sys<1024  ● reg<49152  ● dyn≥49152  │  ? help  k kill  / filter  s sort  a scope  p pause  q quit";
        let drawn = text(&screen(&mut app, 124, 27));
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
                "║  PORT  SERVICE / HINT PROJECT / PROCESS  PROTO STATE        PID ",
                "║▶ 3000  Next.js        storefront         TCP   LISTEN 2     4101 ",
            ),
            (
                60,
                "║  PORT  SERVICE / HINT PROJECT / PROCESS                  ║",
                "║▶ 3000  Next.js        storefront                         ║",
            ),
        ] {
            let drawn = text(&screen(&mut app, width, 14));
            assert!(drawn[0].starts_with(" ◢ LIVE 1000ms"), "{drawn:?}");
            assert!(drawn[2].starts_with(header), "{:?}", drawn[2]);
            assert!(drawn[3].starts_with(row), "{:?}", drawn[3]);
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
        // Below the bar, the border and the header: the selected row takes two lines.
        for (y, port, state) in [
            (3, p::BG, p::BG),
            (5, p::NEON_YELLOW, p::NEON_GREEN),
            (6, p::NEON_RED, p::NEON_GREEN),
            (10, p::NEON_GREEN, p::NEON_CYAN),
        ] {
            assert_eq!((drawn[(3, y)].fg, drawn[(49, y)].fg), (port, state), "{y}");
        }
        assert_eq!((drawn[(3, 3)].bg, drawn[(3, 5)].bg), (p::FRAME, p::PANEL));
    }
}
