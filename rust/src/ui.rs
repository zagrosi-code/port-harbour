//! Rendering. Retro neon pixel-art look.

mod bars;
mod modal;
mod palette;
mod stats;
mod table;
#[cfg(test)]
pub mod tests;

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
