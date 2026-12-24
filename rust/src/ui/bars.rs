//! The banner, the state bar and the key legend.

use ratatui::layout::{Alignment, Rect};
use ratatui::style::{Modifier, Style, Stylize};
use ratatui::text::{Line, Span};
use ratatui::widgets::Paragraph;
use ratatui::Frame;

use super::palette as p;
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
        Some(reason) => format!("scan failed: {reason}  "),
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
            format!("{}", app.filtered.len()),
            Style::default().fg(p::NEON_PINK).bold(),
        ),
        Span::raw("  "),
        scan(app),
        Span::raw("  "),
        Span::styled(
            if app.filter.is_empty() {
                String::new()
            } else {
                format!("filter='{}'", app.filter)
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

pub fn legend(f: &mut Frame, area: Rect) {
    let line = Line::from(vec![
        Span::styled("●", Style::default().fg(p::NEON_RED)),
        Span::raw(" sys<1024  "),
        Span::styled("●", Style::default().fg(p::NEON_YELLOW)),
        Span::raw(" reg<49152  "),
        Span::styled("●", Style::default().fg(p::NEON_GREEN)),
        Span::raw(" dyn≥49152  │  "),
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
