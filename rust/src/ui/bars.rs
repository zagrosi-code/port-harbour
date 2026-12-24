//! The banner, the state bar, the filter box and the key legend.

use ratatui::layout::{Alignment, Rect};
use ratatui::style::{Modifier, Style, Stylize};
use ratatui::text::{Line, Span};
use ratatui::widgets::Paragraph;
use ratatui::Frame;

use super::{neon_block, palette as p, text};
use crate::app::App;

const BANNER: [&str; 5] = [
    "█▀█ █▀█ █▀█ ▀█▀   █ █ █ ▀█",
    "█▀▀ █▄█ █▀▄  █    ▀▄▀ █ █▄",
    "                          ",
    "  ░▒▓ live port radar ▓▒░ ",
    "                          ",
];

const SCAN_GLYPHS: [&str; 4] = ["◢", "◣", "◤", "◥"];

pub fn banner(f: &mut Frame, area: Rect, app: &App) {
    let phase = (app.tick / 2) as usize;
    let cols = [p::NEON_PINK, p::NEON_CYAN, p::NEON_PURPLE, p::NEON_GREEN];
    let mut lines: Vec<Line> = Vec::new();
    for (i, raw) in BANNER.iter().enumerate() {
        let style = Style::default()
            .fg(cols[(i + phase) % cols.len()])
            .add_modifier(Modifier::BOLD);
        lines.push(Line::from(Span::styled((*raw).to_string(), style)));
    }
    let para = Paragraph::new(lines)
        .alignment(Alignment::Center)
        .style(Style::default().bg(p::BG));
    f.render_widget(para, area);
}

pub fn state(f: &mut Frame, area: Rect, app: &App) {
    let glyph = SCAN_GLYPHS[(app.tick as usize) % SCAN_GLYPHS.len()];
    let state = if app.paused {
        Span::styled("◼ PAUSED", Style::default().fg(p::NEON_RED).bold())
    } else {
        Span::styled(
            format!("{glyph} LIVE {:>4}ms", app.interval_ms),
            Style::default().fg(p::NEON_GREEN).bold(),
        )
    };
    let scope = if app.listening_only { "LISTEN" } else { "ALL" };
    let sort_arrow = if app.sort_reverse { "▼" } else { "▲" };
    // Why the list is old comes first, because a narrow window cuts the end.
    let failure = match &app.failure {
        Some(reason) => format!("scan failed: {}  ", text::clean(reason)),
        None => String::new(),
    };
    let bar = Line::from(vec![
        Span::raw(" "),
        state,
        Span::raw("  "),
        Span::styled(failure, Style::default().fg(p::NEON_RED).bold()),
        Span::styled("scope=", Style::default().fg(p::TEXT_DIM)),
        Span::styled(scope, Style::default().fg(p::NEON_CYAN).bold()),
        Span::raw("  "),
        Span::styled("sort=", Style::default().fg(p::TEXT_DIM)),
        Span::styled(
            format!("{} {}", app.sort_key.label(), sort_arrow),
            Style::default().fg(p::NEON_YELLOW).bold(),
        ),
        Span::raw("  "),
        Span::styled("rows=", Style::default().fg(p::TEXT_DIM)),
        Span::styled(
            app.matches.to_string(),
            Style::default().fg(p::NEON_PINK).bold(),
        ),
        Span::raw("  "),
        scan(app),
        Span::raw("  "),
        Span::styled(
            if app.filter.is_empty() {
                String::new()
            } else {
                format!("filter='{}'", text::clean(&app.filter))
            },
            Style::default().fg(p::NEON_PURPLE).italic(),
        ),
    ]);

    let para = Paragraph::new(bar).style(Style::default().bg(p::BG_ALT));
    f.render_widget(para, area);
}

/// The scan that someone waits for or that takes long, or how long the last one took.
fn scan(app: &App) -> Span<'static> {
    let running = app.running.as_ref();
    let seconds = running.map_or(0, |r| r.since.elapsed().as_secs());
    let (text, color) = if seconds > 0 {
        (format!("scanning {seconds}s"), p::NEON_YELLOW)
    } else if app.scan_at.is_some() || running.is_some_and(|r| r.asked) {
        ("scanning".into(), p::NEON_YELLOW)
    } else {
        (format!("scan {:>3}ms", app.last_scan_ms), p::TEXT_DIM)
    };
    Span::styled(text, Style::default().fg(color))
}

pub fn filter(f: &mut Frame, area: Rect, app: &App) {
    let title = if app.filter_mode {
        " FILTER (Esc to clear, Enter to apply) "
    } else {
        " FILTER "
    };
    let color = if app.filter_mode {
        p::NEON_YELLOW
    } else {
        p::FRAME_DIM
    };
    let block = neon_block(title, color);
    let inner = block.inner(area);
    f.render_widget(block, area);
    // The end stays in view, because that is where the user types.
    let room = usize::from(inner.width).saturating_sub(3);
    let text = Line::from(vec![
        Span::styled("▶ ", Style::default().fg(p::NEON_PINK).bold()),
        Span::styled(
            text::cut_start(&app.filter, room),
            Style::default().fg(p::NEON_CYAN).bold(),
        ),
        Span::styled(
            if app.filter_mode { "▌" } else { "" },
            Style::default().fg(p::NEON_PINK),
        ),
    ]);
    f.render_widget(Paragraph::new(text), inner);
}

pub fn legend(f: &mut Frame, area: Rect) {
    let mut line = Line::default();
    for (sign, color, meaning) in p::PORT_KINDS {
        line.push_span(Span::styled(sign, Style::default().fg(color)));
        line.push_span(format!(" {meaning}  "));
    }
    line.extend([
        Span::raw("│  "),
        Span::styled("?", Style::default().fg(p::NEON_CYAN).bold()),
        Span::raw(" help  "),
        Span::styled("k", Style::default().fg(p::NEON_PINK).bold()),
        Span::raw(" kill  "),
        Span::styled("/", Style::default().fg(p::NEON_PINK).bold()),
        Span::raw(" filter  "),
        Span::styled("s", Style::default().fg(p::NEON_PINK).bold()),
        Span::raw(" sort  "),
        Span::styled("a", Style::default().fg(p::NEON_PINK).bold()),
        Span::raw(" scope  "),
        Span::styled("p", Style::default().fg(p::NEON_PINK).bold()),
        Span::raw(" pause  "),
        Span::styled("q", Style::default().fg(p::NEON_PINK).bold()),
        Span::raw(" quit"),
    ]);
    let para = Paragraph::new(line).style(Style::default().bg(p::BG_ALT).fg(p::TEXT_DIM));
    f.render_widget(para, area);
}
