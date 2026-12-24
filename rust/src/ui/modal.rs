//! Boxes drawn over the table.

use ratatui::layout::{Alignment, Constraint, Direction, Layout, Rect};
use ratatui::style::{Style, Stylize};
use ratatui::text::{Line, Span};
use ratatui::widgets::{Block, BorderType, Borders, Clear, Paragraph};
use ratatui::Frame;

use super::palette as p;
use crate::app::KillTarget;

pub fn kill(f: &mut Frame, target: &KillTarget) {
    let area = centered_rect(60, 30, f.area());
    f.render_widget(Clear, area);
    let block = Block::default()
        .borders(Borders::ALL)
        .border_type(BorderType::Double)
        .border_style(Style::default().fg(p::NEON_RED).bold())
        .title(Span::styled(
            " ⚠  KILL PROCESS ",
            Style::default().fg(p::NEON_RED).bold(),
        ))
        .style(Style::default().bg(p::BG_ALT));
    let inner = block.inner(area);
    f.render_widget(block, area);

    let lines = vec![
        Line::from(""),
        Line::from(Span::styled(
            format!(
                "{} → PID {} ({})",
                crate::TERMINATION_LABEL,
                target.pid,
                target.name
            ),
            Style::default().fg(p::NEON_YELLOW).bold(),
        ))
        .alignment(Alignment::Center),
        Line::from(Span::styled(
            format!("holding port {}", target.port),
            Style::default().fg(p::TEXT_DIM),
        ))
        .alignment(Alignment::Center),
        Line::from(""),
        Line::from(vec![
            Span::styled("[Y]", Style::default().fg(p::NEON_RED).bold()),
            Span::raw(" confirm   "),
            Span::styled("[N/Esc]", Style::default().fg(p::NEON_CYAN).bold()),
            Span::raw(" cancel"),
        ])
        .alignment(Alignment::Center),
    ];
    f.render_widget(Paragraph::new(lines), inner);
}

pub fn help(f: &mut Frame) {
    let area = centered_rect(60, 70, f.area());
    f.render_widget(Clear, area);
    let block = Block::default()
        .borders(Borders::ALL)
        .border_type(BorderType::Double)
        .border_style(Style::default().fg(p::NEON_CYAN).bold())
        .title(Span::styled(
            " ░▒▓ HELP ▓▒░ ",
            Style::default().fg(p::NEON_CYAN).bold(),
        ))
        .style(Style::default().bg(p::BG_ALT));
    let inner = block.inner(area);
    f.render_widget(block, area);

    let kb = |k: &str, d: &str| {
        Line::from(vec![
            Span::styled(
                format!("  {k:<10}"),
                Style::default().fg(p::NEON_PINK).bold(),
            ),
            Span::styled(d.to_string(), Style::default().fg(p::TEXT)),
        ])
    };
    let lines = vec![
        Line::from(Span::styled(
            "Navigation",
            Style::default().fg(p::NEON_YELLOW).bold(),
        )),
        kb("↑/K", "row up"),
        kb("↓/j", "row down"),
        kb("PgUp/PgDn", "page"),
        kb("Home/End", "first/last"),
        Line::from(""),
        Line::from(Span::styled(
            "Actions",
            Style::default().fg(p::NEON_YELLOW).bold(),
        )),
        kb(
            "k",
            if cfg!(windows) {
                "force terminate selected PID"
            } else {
                "kill selected PID (SIGTERM)"
            },
        ),
        kb("y", "copy selected PID to clipboard"),
        kb("r", "force refresh"),
        kb("p", "pause / resume"),
        kb("a", "toggle LISTEN/ALL scope"),
        kb("s", "cycle sort key"),
        kb("S", "reverse sort"),
        kb("/", "filter mode"),
        kb("Esc", "exit filter / close modal"),
        kb("+/-", "faster / slower refresh"),
        kb("g", "toggle stats panel"),
        kb("b", "toggle banner"),
        kb("?", "this help"),
        kb("q", "quit"),
    ];
    f.render_widget(Paragraph::new(lines), inner);
}

pub fn toast(f: &mut Frame, msg: &str) {
    let area = f.area();
    let width = (msg.len() as u16 + 4).min(area.width.saturating_sub(4));
    let rect = Rect {
        x: area.x + area.width.saturating_sub(width + 2),
        y: area.y + area.height.saturating_sub(4),
        width,
        height: 3,
    };
    f.render_widget(Clear, rect);
    let block = Block::default()
        .borders(Borders::ALL)
        .border_type(BorderType::Rounded)
        .border_style(Style::default().fg(p::NEON_YELLOW))
        .style(Style::default().bg(p::BG_ALT));
    let inner = block.inner(rect);
    f.render_widget(block, rect);
    f.render_widget(
        Paragraph::new(Span::styled(
            msg.to_string(),
            Style::default().fg(p::NEON_YELLOW).bold(),
        ))
        .alignment(Alignment::Center),
        inner,
    );
}

fn centered_rect(pct_x: u16, pct_y: u16, r: Rect) -> Rect {
    let v = Layout::default()
        .direction(Direction::Vertical)
        .constraints([
            Constraint::Percentage((100 - pct_y) / 2),
            Constraint::Percentage(pct_y),
            Constraint::Percentage((100 - pct_y) / 2),
        ])
        .split(r);
    Layout::default()
        .direction(Direction::Horizontal)
        .constraints([
            Constraint::Percentage((100 - pct_x) / 2),
            Constraint::Percentage(pct_x),
            Constraint::Percentage((100 - pct_x) / 2),
        ])
        .split(v[1])[1]
}
