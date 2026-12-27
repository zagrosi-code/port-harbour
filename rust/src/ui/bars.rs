//! The banner, the state bar, the filter box and the bar with the keys.

mod hints;
mod status;

use ratatui::layout::{Alignment, Rect};
use ratatui::style::{Modifier, Style, Stylize};
use ratatui::text::{Line, Span};
use ratatui::widgets::Paragraph;
use ratatui::Frame;

use super::{neon_block, palette as p, text};
use crate::app::App;
pub(super) use hints::keys;
pub(super) use status::state;

const BANNER: [&str; 5] = [
    "█▀█ █▀█ █▀█ ▀█▀   █ █ ▄▀▄ █▀█ █▀▄ █▀█ █ █ █▀█",
    "█▀▀ █▄█ █▀▄  █    █▀█ █▀█ █▀▄ █▄█ █▄█ █▄█ █▀▄",
    "",
    "░▒▓ live port radar ▓▒░",
    "",
];

pub(super) fn banner(f: &mut Frame, area: Rect, app: &App) {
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
