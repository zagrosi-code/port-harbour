//! The list of ports.

mod cells;
mod columns;
#[cfg(test)]
mod tests;

use ratatui::layout::{Constraint, Layout, Rect};
use ratatui::style::{Style, Stylize};
use ratatui::text::{Line, Span};
use ratatui::widgets::Borders;
use ratatui::Frame;

use super::{palette as p, pane, text, words};
use crate::app::{plain_path, App, Line as Shown, Project};
use cells::{cells, header};
pub(super) use columns::cpu_note;
use columns::{columns, COLUMNS};

/// Without the details below it, the list itself says on its edge what they would say about the
/// selected line and its numbers.
pub(super) fn draw(f: &mut Frame, area: Rect, app: &mut App, is_alone: bool) {
    let mut block = pane(words::PORTS);
    if !is_alone {
        block = block.borders(Borders::ALL - Borders::BOTTOM);
    }
    let inner = block.inner(area);
    let columns = columns(inner, app);
    if is_alone {
        let mut room = usize::from(area.width).saturating_sub(12);
        if let Some(note) = cpu_note(inner.width, app) {
            block = block.title_bottom(Line::styled(note, p::TEXT_DIM));
            room = room.saturating_sub(note.len());
        }
        if let Some(Project::Folder(folder)) = app.selected_project() {
            let folder = text::cut_start(&plain_path(&folder), room);
            let title = Line::styled(format!(" {folder} "), Style::default().fg(p::TEXT));
            block = block.title_bottom(title.right_aligned());
        }
    }
    f.render_widget(block, area);
    // If there is only one line, it is for the selected row.
    let titles = Constraint::Length(u16::from(inner.height > 1));
    let [head, body] = Layout::vertical([titles, Constraint::Fill(1)]).areas(inner);
    if app.lines.is_empty() {
        f.render_widget(Span::styled(nothing(app), p::TEXT_DIM), body);
        return;
    }

    let cell_of = |line: Rect, column: &Rect| Rect {
        x: column.x,
        width: column.width,
        ..line
    };
    for ((mut title, ..), column) in COLUMNS.into_iter().zip(&columns) {
        if title.len() > column.width.into() {
            title = title.split(" / ").next().unwrap_or_default();
        }
        let title = Span::styled(title, p::TEXT_DIM);
        f.render_widget(title, cell_of(head, column));
    }

    let height = usize::from(body.height);
    app.offset = first_in_view(app, height);
    for (area, mut line) in body.rows().zip(app.offset..app.lines.len()) {
        let is_selected = line == app.cursor;
        // The project of the rows in view stays at the top.
        if line == app.offset && height > 1 {
            let mut above = app.lines[..=line].iter();
            line = above
                .rposition(|l| matches!(l, Shown::Header(_)))
                .unwrap_or(line);
        }
        // A lamp keeps its colors on the chosen line. Without colors all of that line is
        // reversed, so there it is like the rest.
        let mut lamp = None;
        match &app.lines[line] {
            Shown::Header(group) => f.render_widget(header(app, group, area.width), area),
            Shown::Entry(entry) => {
                if is_selected {
                    f.render_widget("▶", area);
                }
                for (cell, column) in cells(app, *entry, &columns).into_iter().zip(&columns) {
                    f.render_widget(cell, cell_of(area, column));
                }
                // In a window of a few columns there is no room for it.
                if is_selected && app.has_colors && columns[0].width > 0 {
                    let at = (columns[0].x, area.y);
                    let cell = f.buffer_mut()[at].clone();
                    lamp = (cell.symbol() != " ").then_some((at, cell));
                }
            }
        }
        if is_selected {
            let style = Style::default().bg(p::ACCENT).fg(p::ON_ACCENT).bold();
            f.buffer_mut().set_style(area, style);
        }
        if let Some((at, cell)) = lamp {
            f.buffer_mut()[at] = cell;
        }
    }
}

/// Why there is no row.
fn nothing(app: &App) -> &'static str {
    if app.tick == 0 {
        "Looking at the ports…"
    } else if !app.conns.is_empty() && !app.filter.is_empty() {
        "Nothing matches the filter. Esc clears it."
    } else if app.failure.is_some() {
        "Nothing is known yet. r scans again."
    } else if app.network_only {
        "No TCP port is known to be open to the network. e shows the rest."
    } else {
        words::NONE_FOUND
    }
}

/// The first line in view. It moves no further than the selected line needs.
fn first_in_view(app: &App, height: usize) -> usize {
    // A row needs a line above it, for its header.
    let is_grouped = matches!(app.lines[0], Shown::Header(_));
    let is_row = matches!(app.lines[app.cursor], Shown::Entry(_));
    let above = usize::from(is_grouped && is_row && height > 1);
    let lowest = (app.cursor + 1).saturating_sub(height);
    let highest = app.cursor - above;
    let end = app.lines.len().saturating_sub(height);
    app.offset.min(highest).max(lowest).min(end)
}
