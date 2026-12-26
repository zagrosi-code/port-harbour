//! The list of ports.

#[cfg(test)]
mod tests;

use ratatui::layout::{Constraint, Layout, Rect};
use ratatui::style::{Style, Stylize};
use ratatui::text::{Line, Span};
use ratatui::widgets::Borders;
use ratatui::Frame;

use super::{neon_block, palette as p, text};
use crate::app::{plain_path, App, Entry, Group, Line as Shown, Project, SortKey};
use crate::conn::Conn;
use crate::reach::Reach;
use crate::units;

const TITLES: [&str; 12] = [
    "  PORT",
    "SERVICE / HINT",
    "PROJECT / PROCESS",
    "REACH",
    "  CPU",
    " MEMORY",
    "STATE",
    "PROTO",
    "PID",
    "USER",
    "LOCAL",
    "REMOTE",
];

/// Without the details below it, the list shows the folder of the selected line itself.
pub fn draw(f: &mut Frame, area: Rect, app: &mut App, is_alone: bool) {
    let mut block = neon_block("PORTS", p::NEON_PINK);
    if !is_alone {
        block = block.borders(Borders::ALL - Borders::BOTTOM);
    } else if let Some(Project::Folder(folder)) = app.selected_project() {
        let room = usize::from(area.width).saturating_sub(12);
        let folder = text::cut_start(&plain_path(&folder), room);
        let title = Line::styled(format!(" {folder} "), Style::default().fg(p::TEXT));
        block = block.title_bottom(title.right_aligned());
    }
    let inner = block.inner(area);
    f.render_widget(block, area);
    // If there is only one line, it is for the selected row.
    let titles = Constraint::Length(u16::from(inner.height > 1));
    let [head, body] = Layout::vertical([titles, Constraint::Fill(1)]).areas(inner);
    if app.lines.is_empty() {
        f.render_widget(Span::styled(nothing(app), p::TEXT_DIM), body);
        return;
    }

    // Listeners have no other end.
    let columns = columns(inner, !app.listening_only && !app.network_only);
    let cell_of = |line: Rect, column: &Rect| Rect {
        x: column.x,
        width: column.width,
        ..line
    };
    for (mut title, column) in TITLES.into_iter().zip(&columns) {
        if title.len() > column.width.into() {
            title = title.split(" / ").next().unwrap_or_default();
        }
        let title = Span::styled(title, Style::default().fg(p::NEON_PINK).bold());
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
        match &app.lines[line] {
            Shown::Header(group) => f.render_widget(header(app, group, area.width), area),
            Shown::Entry(entry) => {
                if is_selected {
                    f.render_widget("▶", area);
                }
                for (cell, column) in cells(app, *entry, &columns).into_iter().zip(&columns) {
                    f.render_widget(cell, cell_of(area, column));
                }
            }
        }
        if is_selected {
            let style = Style::default().bg(p::FRAME).fg(p::BG).bold();
            f.buffer_mut().set_style(area, style);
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
        "Nothing that this user can see listens here."
    }
}

/// The columns that fit into `list`, those of the owner first.
fn columns(list: Rect, has_remote: bool) -> Vec<Rect> {
    let count = match list.width {
        0..=45 => 3,
        46..=53 => 4,
        54..=61 => 5,
        62..=77 => 6,
        78..=83 => 7,
        84..=91 => 8,
        92..=102 => 9,
        103..=120 => 10,
        121..=127 => 11,
        128..=131 if has_remote => 11,
        _ => 12,
    };
    let (rest, wide) = (Constraint::Fill(1), list.width > 38);
    let widths = [
        Constraint::Length(7),
        if wide { Constraint::Length(14) } else { rest },
        rest,
        Constraint::Length(9),
        Constraint::Length(5),
        Constraint::Length(7),
        Constraint::Length(11),
        Constraint::Length(5),
        Constraint::Length(7),
        Constraint::Length(10),
        // This holds 127.0.0.1 with any port.
        Constraint::Min(15),
        if has_remote {
            rest
        } else {
            Constraint::Length(6)
        },
    ];
    let cells = Rect {
        x: list.x + 2.min(list.width),
        width: list.width.saturating_sub(2),
        ..list
    };
    let areas = Layout::horizontal(&widths[..count]).spacing(1).split(cells);
    areas.to_vec()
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

fn header(app: &App, group: &Group, width: u16) -> Line<'static> {
    let is_listener = |entry: &&Entry| app.conns[entry.first].state == "LISTEN";
    let listeners = group.entries.iter().filter(is_listener).count();
    let connections = group.entries.len() - listeners;
    let counts: Vec<_> = [(listeners, "listener"), (connections, "connection")]
        .into_iter()
        .filter(|(count, _)| *count > 0)
        .map(|(count, word)| format!("{count} {word}{}", if count == 1 { "" } else { "s" }))
        .collect();
    let mut counts = counts.join(", ");
    let width = usize::from(width);
    // The name is worth more than the words.
    if width < counts.len() + 16 {
        counts = group.entries.len().to_string();
    }
    let room = width.saturating_sub(counts.len() + 4);
    let label = if group.label.contains(['/', '\\']) {
        text::cut_start(&group.label, room)
    } else {
        text::cut(&group.label, room)
    };
    Line::from(vec![
        Span::styled(
            if group.folded { "▸ " } else { "▾ " },
            Style::default().fg(p::NEON_PINK).bold(),
        ),
        Span::styled(label, Style::default().fg(p::TEXT).bold()),
        Span::styled(format!("  {counts}"), Style::default().fg(p::TEXT_DIM)),
    ])
}

/// What a row has in each of the `columns`, and in those that do not fit.
fn cells(app: &App, entry: Entry, columns: &[Rect]) -> [Line<'static>; 12] {
    let c = &app.conns[entry.first];
    let width = |column: usize| columns.get(column).map_or(0, |area| area.width.into());
    let cell = |column, text: &str, color| {
        let text = text::cut(text, width(column));
        Line::styled(text, Style::default().fg(color))
    };
    let (sign, color) = p::port_kind(c.port);
    let state = match app.clients(entry) {
        Some(0) => "LISTEN idle".into(),
        Some(n) => format!("LISTEN {n}"),
        None => c.state.clone(),
    };
    let unknown = || "·".to_owned();
    let reach = app.reach(entry);
    let cpu = c.load.and_then(|load| load.cpu_percent);
    let cpu = cpu.map_or_else(unknown, |percent| format!("{percent}%"));
    let memory = c.load.map(|load| units::size(load.memory_bytes));
    let memory = memory.unwrap_or_else(unknown);
    [
        cell(0, &format!("{sign} {}", c.port), color).bold(),
        cell(
            1,
            &c.service_label().unwrap_or_else(unknown),
            p::NEON_PURPLE,
        ),
        owner(app, c, width(2)),
        cell(3, reach.map_or("·", Reach::label), p::reach_color(reach)),
        cell(4, &format!("{cpu:>5}"), p::TEXT),
        cell(5, &format!("{memory:>7}"), p::TEXT),
        cell(6, &state, p::state_color(&c.state)),
        cell(7, &app.proto(entry), p::NEON_ORANGE),
        cell(
            8,
            &c.pid.map_or_else(unknown, |pid| pid.to_string()),
            p::TEXT,
        ),
        cell(9, &c.user, p::TEXT_DIM),
        cell(10, &c.local, p::TEXT),
        cell(11, &c.remote, p::TEXT_DIM),
    ]
}

/// The project, unless the header says the same, and the process.
fn owner(app: &App, c: &Conn, width: usize) -> Line<'static> {
    let process = |room| Span::styled(text::cut(&c.process, room), p::NEON_CYAN);
    let is_new = |name: &&str| {
        app.sort_key != SortKey::Project || !Project::of(c).name().eq_ignore_ascii_case(name)
    };
    let Some(name) = c.identity.project.as_deref().filter(is_new) else {
        return process(width).into();
    };
    let bold = |name| Span::styled(name, Style::default().fg(p::TEXT).bold());
    if width < 12 {
        return bold(text::cut(name, width)).into();
    }
    // A long name leaves half of the room to the process.
    let room = width - 3;
    let process = process(room.saturating_sub(text::width(name)).max(room / 2));
    let name = text::cut(name, room - process.width());
    Line::from(vec![bold(name), Span::styled(" · ", p::TEXT_DIM), process])
}
