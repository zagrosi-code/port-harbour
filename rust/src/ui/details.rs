//! The pane with all that is known about the selected line. It has no command line and
//! no other end of a connection, because both can tell secrets.

use ratatui::layout::Rect;
use ratatui::style::{Style, Stylize};
use ratatui::symbols::border;
use ratatui::text::{Line, Span};
use ratatui::Frame;

use super::{neon_block, palette as p, table, text};
use crate::app::{plain_path, App, Entry, Group, Line as Shown, Project};
use crate::conn::Conn;
use crate::services::well_known;
use crate::tunnel::{Guests, Opening};
use crate::{pages, units};

pub const LINES: u16 = 5;

/// The columns of a label with the space after it.
const LABEL: usize = 9;

/// What a line has at its start and after one and two thirds of it. Each keeps its place
/// when another is not known.
type Fields = [Option<(&'static str, String)>; 3];

pub fn draw(f: &mut Frame, area: Rect, app: &App) {
    let edges = border::Set {
        top_left: "╠",
        top_right: "╣",
        ..border::DOUBLE
    };
    let mut block = neon_block("DETAILS", p::NEON_PINK).border_set(edges);
    let inner = block.inner(area);
    if let Some(note) = note(app, inner.width) {
        block = block.title(Line::styled(note, p::TEXT_DIM).right_aligned());
    }
    f.render_widget(block, area);
    let lines = match app.lines.get(app.cursor) {
        Some(Shown::Entry(entry)) => listener(app, *entry),
        Some(Shown::Header(group)) => project(app, group),
        None => return,
    };
    for (row, fields) in inner.rows().zip(lines) {
        // A value has room up to the next one.
        let mut end = row.right();
        for (third, field) in fields.into_iter().enumerate().rev() {
            let Some((label, value)) = field else {
                continue;
            };
            let x = row.x + row.width / 3 * third as u16;
            let width = end - x;
            let room = usize::from(width).saturating_sub(LABEL + 1);
            // The end of a folder says more than its start.
            let cut = if label == "Project" {
                text::cut_start
            } else {
                text::cut
            };
            let line = Line::from(vec![
                Span::styled(format!("{label:<LABEL$}"), p::TEXT_DIM),
                Span::styled(cut(&value, room), Style::default().fg(p::TEXT).bold()),
            ]);
            f.render_widget(line, Rect { x, width, ..row });
            end = x;
        }
    }
}

/// What to know about the numbers of the selected line, or about those of the list above it.
fn note(app: &App, width: u16) -> Option<&'static str> {
    let selected = app.selected_conn();
    if selected.is_some_and(|c| others(c) > 0) {
        return Some(" shared memory counts for each process ");
    }
    // Its own percentage has its meaning beside it.
    let has_percent = selected.and_then(Conn::cpu_percent).is_some();
    table::cpu_note(width, app).filter(|_| !has_percent)
}

fn listener(app: &App, entry: Entry) -> [Fields; LINES as usize] {
    let c = &app.conns[entry.first];
    // The scanner writes a question mark for what it does not know.
    let known = |name: &str| (name != "?").then(|| name.to_owned());
    let process = [
        known(&c.process),
        c.pid.map(|pid| format!("PID {pid}")),
        c.container_engine.map(|engine| format!("part of {engine}")),
        match others(c) {
            0 => None,
            1 => Some("with 1 other".into()),
            others => Some(format!("with {others} others")),
        },
    ];
    let age = |at| units::age(app.scanned_at.saturating_sub(at));
    let running = [
        c.started_at.map(age),
        c.load.map(|load| units::size(load.memory_bytes)),
        c.cpu_percent()
            .map(|percent| format!("{percent}% of one core")),
    ];
    // It may lead to one of the sockets only.
    let (asking, open) = match app.sockets(entry).filter_map(|c| c.opening).min() {
        Some(opening) => match asks(opening) {
            Some(text) => (Some(("Tunnel", text)), None),
            None => (None, Some(("Tunnel", opening.tool.into()))),
        },
        None => (None, None),
    };
    let activity = match app.clients(entry) {
        Some(0) => Some(("Clients", "none".into())),
        Some(n) => Some(("Clients", n.to_string())),
        None if c.state != "LISTEN" => Some(("State", c.state.clone())),
        None => None,
    };
    [
        [
            Some(("Address", address(app, entry))),
            None,
            app.reach(entry)
                .map(|reach| ("Reach", reach.label().into())),
        ],
        [
            all_of(process).map(|text| ("Process", text)),
            None,
            known(&c.user).map(|user| ("User", user)),
        ],
        [service(c).map(|text| ("Service", text)), asking, open],
        [
            all_of(running).map(|text| ("Running", text)),
            None,
            activity,
        ],
        [
            folder(&Project::of(c), c.identity.project.as_deref()),
            None,
            None,
        ],
    ]
}

/// Those of the `parts` that are known, if any are.
fn all_of<const N: usize>(parts: [Option<String>; N]) -> Option<String> {
    let parts: Vec<_> = parts.into_iter().flatten().collect();
    (!parts.is_empty()).then(|| parts.join(", "))
}

/// How many processes the load is of, beside the one that is named.
fn others(c: &Conn) -> usize {
    c.load.map_or(0, |load| load.processes.saturating_sub(1))
}

/// A tunnel that does not let everybody in, or may not.
fn asks(Opening { guests, tool }: Opening) -> Option<String> {
    Some(match guests {
        Guests::Anybody => return None,
        Guests::Unknown => format!("{tool}, who gets in is not known"),
        Guests::Password => format!("{tool}, asks for a password"),
        Guests::Token => format!("{tool}, asks for a token"),
        Guests::Account => format!("{tool}, asks for an account"),
    })
}

/// What a folded header hides.
fn project(app: &App, group: &Group) -> [Fields; LINES as usize] {
    let mut ports: Vec<_> = group
        .entries
        .iter()
        .map(|e| app.conns[e.first].port)
        .collect();
    ports.sort_unstable();
    ports.dedup();
    let ports: Vec<_> = ports.iter().map(u16::to_string).collect();
    [
        [Some(("Ports", ports.join(", "))), None, None],
        [None, None, None],
        [None, None, None],
        [None, None, None],
        [folder(&group.project, None), None, None],
    ]
}

fn address(app: &App, entry: Entry) -> String {
    let mut hosts: Vec<_> = app.sockets(entry).map(|c| c.local.as_str()).collect();
    hosts.dedup();
    let place = if hosts[0].starts_with("*:") {
        " on every address"
    } else {
        ""
    };
    format!("{} {}{place}", app.proto(entry), hosts.join(", "))
}

/// What was recognised or, without that, what usually has this port.
fn service(c: &Conn) -> Option<String> {
    let usual = match well_known(pages::answering_port(c)) {
        "" => None,
        name => Some(format!("usually {name}")),
    };
    let Some(forward) = c.forward else {
        let known = c.identity.framework.map(|name| match c.keep_local {
            Some(setting) => format!("{name}, keep it local: {setting}"),
            None => name.to_owned(),
        });
        return known.or(usual);
    };
    let kind = match forward.kind {
        "ssh" => "SSH",
        "socks" => "SOCKS",
        other => other,
    };
    Some(match (forward.target_port, usual) {
        (Some(port), Some(usual)) => format!("{kind} forward to port {port}, {usual}"),
        (Some(port), None) => format!("{kind} forward to port {port}"),
        (None, _) => format!("{kind} forward"),
    })
}

/// The project's folder, after the name of the package if that is another one.
fn folder(project: &Project, package: Option<&str>) -> Option<(&'static str, String)> {
    let text = match project {
        Project::Folder(folder) => {
            let package = package.filter(|name| !project.name().eq_ignore_ascii_case(name));
            let folder = plain_path(folder);
            package.map_or(folder.clone(), |name| format!("{name} in {folder}"))
        }
        Project::Name(name) => name.clone(),
        Project::None => return None,
    };
    Some(("Project", text))
}

#[cfg(test)]
mod tests;
