//! The banner, the state bar, the filter box and the bar with the keys.

mod hints;
mod status;

use ratatui::layout::{Alignment, Rect};
use ratatui::style::{Style, Stylize};
use ratatui::text::{Line, Span};
use ratatui::widgets::Paragraph;
use ratatui::Frame;

use super::{palette as p, pane, text, words};
use crate::app::App;
pub(super) use hints::keys;
pub(super) use status::state;

pub(super) fn banner(f: &mut Frame, area: Rect) {
    let letters = Style::default().fg(p::ACCENT).bold();
    let lines = vec![
        Line::styled("█▀█ █▀█ █▀█ ▀█▀   █ █ ▄▀▄ █▀█ █▀▄ █▀█ █ █ █▀█", letters),
        Line::styled("█▀▀ █▄█ █▀▄  █    █▀█ █▀█ █▀▄ █▄█ █▄█ █▄█ █▀▄", letters),
        Line::default(),
        Line::styled(words::MOTTO, Style::default().fg(p::TEXT_DIM).bold()),
    ];
    let para = Paragraph::new(lines)
        .alignment(Alignment::Center)
        .style(Style::default().bg(p::GROUND));
    f.render_widget(para, area);
}

fn width(spans: &[Span]) -> usize {
    spans.iter().map(Span::width).sum()
}

/// As many of the `groups` as one line has room for, each of them whole. Every one has two
/// spaces at its end.
fn fitting(groups: Vec<Vec<Span<'static>>>, area: Rect) -> Line<'static> {
    let mut line = Line::raw(" ");
    for group in groups {
        // The last two spaces need no room.
        if line.width() + width(&group) > usize::from(area.width) + 2 {
            break;
        }
        line.extend(group);
    }
    line
}

pub(super) fn filter(f: &mut Frame, area: Rect, app: &App) {
    let block = if app.filter_mode {
        pane(words::TYPING).border_style(p::ACCENT)
    } else {
        pane(words::FILTER)
    };
    let inner = block.inner(area);
    f.render_widget(block, area);
    // Amber shows where the keyboard is. A filter that is only switched on is cream.
    let color = if app.filter_mode { p::ACCENT } else { p::TEXT };
    // The end stays in view, because that is where the user types.
    let room = usize::from(inner.width).saturating_sub(3);
    let text = Line::from(vec![
        Span::styled("▶ ", Style::default().fg(color).bold()),
        Span::styled(
            text::cut_start(&app.filter, room),
            Style::default().fg(color).bold(),
        ),
        Span::styled(
            if app.filter_mode { "▌" } else { "" },
            Style::default().fg(p::ACCENT),
        ),
    ]);
    f.render_widget(Paragraph::new(text), inner);
}
