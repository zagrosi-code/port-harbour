//! Rendering. Retro neon pixel-art look.

mod bars;
mod details;
mod expected;
mod help;
mod layout;
mod modal;
mod palette;
mod stats;
mod table;
#[cfg(test)]
pub mod tests;
pub mod text;

use ratatui::style::{Color, Modifier, Style, Stylize};
use ratatui::text::Span;
use ratatui::widgets::{Block, BorderType, Borders};
use ratatui::Frame;

use crate::app::App;
pub use layout::{is_drawn, shows_rows};
use palette as p;

pub fn draw(f: &mut Frame, app: &mut App) {
    app.window = f.area();
    let bg = Block::new().style(Style::default().bg(p::BG).fg(p::TEXT));
    f.render_widget(bg, app.window);

    let areas = layout::areas(app.window, app);
    bars::banner(f, areas.banner, app);
    bars::state(f, areas.state, app);
    stats::draw(f, areas.totals, app);
    expected::draw(f, areas.expected, app);
    bars::filter(f, areas.filter, app);
    table::draw(f, areas.list, app, areas.details.is_empty());
    details::draw(f, areas.details, app);
    bars::keys(f, areas.keys, app);

    if app.show_help {
        help::draw(f, app);
    }
    if let Some(msg) = app.toast_active() {
        modal::toast(f, msg);
    }
    // Late news must not cover what is asked.
    if let Some(target) = &app.confirm_kill {
        modal::kill(f, target);
    }
    if !app.has_colors {
        remove_colors(f);
    }
}

/// Leaves only what a terminal shows without colors.
fn remove_colors(f: &mut Frame) {
    for cell in &mut f.buffer_mut().content {
        // The background is what tells the selected line from the others.
        if cell.bg == p::FRAME {
            cell.modifier.insert(Modifier::REVERSED);
        }
        (cell.fg, cell.bg) = (Color::Reset, Color::Reset);
    }
}

/// A name and, brighter, its value.
fn fact(name: &'static str, value: String, color: Color) -> Vec<Span<'static>> {
    let value = Span::styled(value, Style::default().fg(color).bold());
    vec![Span::styled(name, p::TEXT_DIM), value]
}

fn neon_block(title: &str, color: Color) -> Block<'_> {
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
