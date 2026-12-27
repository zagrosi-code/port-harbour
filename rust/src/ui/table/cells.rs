//! What each line of the list says.

use ratatui::layout::Rect;
use ratatui::style::{Style, Stylize};
use ratatui::text::{Line, Span};

use super::columns::CPU;
use crate::app::{App, Entry, Group, Project, SortKey};
use crate::conn::Conn;
use crate::expected::{Port, State};
use crate::reach::Reach;
use crate::ui::{
    palette as p,
    signs::{lamp, PortState},
    text, words,
};
use crate::units;

pub(super) fn header(app: &App, group: &Group, width: u16) -> Line<'static> {
    let is_listener = |entry: &&Entry| app.conns[entry.first].state == "LISTEN";
    let listeners = group.entries.iter().filter(is_listener).count();
    let connections = group.entries.len() - listeners;
    let counts: Vec<_> = [(listeners, words::PORT), (connections, words::CONNECTION)]
        .into_iter()
        .filter(|(count, _)| *count > 0)
        .map(|(count, word)| format!("{count} {word}{}", if count == 1 { "" } else { "s" }))
        .collect();
    let mut counts = counts.join(", ");
    let name = if group.project == Project::None {
        words::NO_PROJECT
    } else {
        &group.label
    };
    let width = usize::from(width);
    // The name is worth more than the words: they go where they would cut a name of up to
    // 16 columns.
    if width < counts.len() + 4 + text::width(&text::clean(name)).min(16) {
        counts = group.entries.len().to_string();
    }
    let room = width.saturating_sub(counts.len() + 4);
    let label = if name.contains(['/', '\\']) {
        text::cut_start(name, room)
    } else {
        text::cut(name, room)
    };
    Line::from(vec![
        Span::styled(
            if group.folded { "▸ " } else { "▾ " },
            Style::default().fg(p::ACCENT).bold(),
        ),
        Span::styled(label, Style::default().fg(p::TEXT).bold()),
        Span::styled(format!("  {counts}"), Style::default().fg(p::TEXT_DIM)),
    ])
}

/// The lamp of a server. A connection has none.
fn port_lamp(app: &App, entry: Entry) -> Option<Span<'static>> {
    let c = &app.conns[entry.first];
    if c.state != "LISTEN" {
        return None;
    }
    let is_taken = |port: &Port| port.port == c.port && port.state == State::Taken;
    let state = if c.is_listener() && app.expected.ports.iter().any(is_taken) {
        PortState::Taken
    } else if app.clients(entry).is_some_and(|clients| clients > 0) {
        PortState::Connected
    } else {
        PortState::Idle
    };
    Some(lamp(state))
}

/// What a row has in each of the `columns`.
pub(super) fn cells(app: &App, entry: Entry, columns: &[Rect; 12]) -> [Line<'static>; 12] {
    let c = &app.conns[entry.first];
    let width = |column: usize| columns[column].width.into();
    let cell = |column, text: &str, color| {
        let text = text::cut(text, width(column));
        Line::styled(text, Style::default().fg(color))
    };
    let state = match app.clients(entry) {
        Some(0) => "LISTEN idle".into(),
        Some(n) => format!("LISTEN {n}"),
        None => c.state.clone(),
    };
    let unknown = || "·".to_owned();
    let reach = app.reach(entry);
    let percent = |percent| format!("{percent}%");
    let cpu = c.cpu_percent().map_or_else(unknown, percent);
    let memory = c.load.map(|load| units::size(load.memory_bytes));
    let memory = memory.unwrap_or_else(unknown);
    [
        // The lamp, a blank and the port. A cut port has to show that it is cut.
        Line::from(vec![
            port_lamp(app, entry).unwrap_or_else(|| Span::raw(" ")),
            Span::raw(" "),
            Span::styled(
                text::cut(&c.port.to_string(), width(0).saturating_sub(2)),
                p::TEXT,
            )
            .bold(),
        ]),
        cell(1, &c.service_label().unwrap_or_else(unknown), p::TEXT),
        owner(app, c, width(2)),
        cell(3, reach.map_or("·", Reach::label), p::reach_color(reach)),
        // From a hundred cores on, the sign has no room.
        cell(CPU, &format!("{cpu:>5.5}"), p::TEXT),
        cell(5, &format!("{memory:>7}"), p::TEXT),
        cell(6, &state, p::state_color(&c.state)),
        cell(7, &app.proto(entry), p::TEXT_DIM),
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
    let process = |room| Span::styled(text::cut(&c.process, room), p::TEXT_DIM);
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
