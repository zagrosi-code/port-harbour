//! The filter box and the port table.

use ratatui::layout::{Constraint, Rect};
use ratatui::style::{Modifier, Style, Stylize};
use ratatui::text::{Line, Span};
use ratatui::widgets::{Cell, Paragraph, Row, Table};
use ratatui::Frame;

use super::{neon_block, palette as p, truncate};
use crate::app::App;
use crate::scan::Conn;

pub fn filter(f: &mut Frame, area: Rect, app: &App) {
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
    let cursor = if app.filter_mode { "▌" } else { "" };
    let text = Line::from(vec![
        Span::styled("▶ ", Style::default().fg(p::NEON_PINK).bold()),
        Span::styled(app.filter.clone(), Style::default().fg(p::NEON_CYAN).bold()),
        Span::styled(cursor, Style::default().fg(p::NEON_PINK)),
    ]);
    f.render_widget(Paragraph::new(text), inner);
}

pub fn draw(f: &mut Frame, area: Rect, app: &mut App) {
    let mut block = neon_block("PORTS", p::NEON_PINK);
    if let Some(root) = app
        .selected_conn()
        .and_then(|c| c.identity.project_root.as_deref())
    {
        block = block.title_bottom(
            Line::styled(
                format!(" {} ", root.display()),
                Style::default().fg(p::TEXT),
            )
            .right_aligned(),
        );
    }
    let inner = block.inner(area);
    f.render_widget(block, area);

    // Prioritize the owner columns in split panes and 80-column terminals.
    let columns = match inner.width {
        0..=64 => 3,
        65..=108 => 6,
        _ => 9,
    };
    let headers = [
        "PORT",
        "SERVICE / HINT",
        "PROJECT / PROCESS",
        "PROTO",
        "STATE",
        "PID",
        "USER",
        "LOCAL",
        "REMOTE",
    ];
    let header = Row::new(headers[..columns].iter().map(|name| h(name)));
    let rows = app.filtered.iter().map(|i| row_for(&app.conns[*i]));
    let widths = [
        Constraint::Length(5),
        Constraint::Length(14),
        Constraint::Length(18),
        Constraint::Length(5),
        Constraint::Length(12),
        Constraint::Length(7),
        Constraint::Length(10),
        Constraint::Fill(1),
        Constraint::Fill(1),
    ];

    let table = Table::new(rows, &widths[..columns])
        .header(header)
        .row_highlight_style(
            Style::default()
                .bg(p::FRAME)
                .fg(p::BG)
                .add_modifier(Modifier::BOLD),
        )
        .highlight_symbol("▶ ")
        .column_spacing(1)
        .style(Style::default().bg(p::PANEL));

    f.render_stateful_widget(table, inner, &mut app.table_state);
}

fn row_for(c: &Conn) -> Row<'static> {
    let port_color = p::port_color(c.port);
    let state_color = p::state_color(&c.state);
    let proto = if c.ipv6 {
        format!("{}6", c.proto)
    } else {
        c.proto.to_string()
    };
    let service = if let Some(route) = c.forward {
        match route.target_port {
            Some(port) => format!("{}→{}", route.kind, port),
            None => format!("{} fwd", route.kind),
        }
    } else {
        match c.identity.framework {
            Some(name) => name.to_string(),
            None if c.service.is_empty() => "·".into(),
            None => format!("~{}", c.service),
        }
    };
    let process = Span::styled(truncate(&c.process, 18), Style::default().fg(p::NEON_CYAN));
    let mut owner = Vec::new();
    if let Some(project) = &c.identity.project {
        owner.push(Line::styled(
            truncate(project, 18),
            Style::default().fg(p::TEXT).bold(),
        ));
    }
    owner.push(Line::from(process));
    let height = owner.len() as u16;
    Row::new(vec![
        Cell::from(Span::styled(
            c.port.to_string(),
            Style::default().fg(port_color).bold(),
        )),
        Cell::from(Span::styled(service, Style::default().fg(p::NEON_PURPLE))),
        Cell::from(ratatui::text::Text::from(owner)),
        Cell::from(Span::styled(proto, Style::default().fg(p::NEON_ORANGE))),
        Cell::from(Span::styled(
            match c.clients {
                Some(0) => "LISTEN idle".into(),
                Some(n) => format!("LISTEN {n}"),
                None => c.state.clone(),
            },
            Style::default().fg(state_color),
        )),
        Cell::from(Span::styled(
            c.pid.map(|p| p.to_string()).unwrap_or("·".into()),
            Style::default().fg(p::TEXT),
        )),
        Cell::from(Span::styled(
            truncate(&c.user, 10),
            Style::default().fg(p::TEXT_DIM),
        )),
        Cell::from(Span::styled(c.local.clone(), Style::default().fg(p::TEXT))),
        Cell::from(Span::styled(
            c.remote.clone(),
            Style::default().fg(p::TEXT_DIM),
        )),
    ])
    .height(height)
}

fn h(s: &'static str) -> Cell<'static> {
    Cell::from(Span::styled(s, Style::default().fg(p::NEON_PINK).bold()))
}
