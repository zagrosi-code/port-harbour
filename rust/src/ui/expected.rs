//! The lines above the list: the expected ports that have no server of their project.

use ratatui::layout::Rect;
use ratatui::style::{Style, Stylize};
use ratatui::text::{Line, Span};
use ratatui::Frame;

use super::{palette as p, text};
use crate::app::App;
use crate::expected::absent;

/// The columns before a name. They have the port where the list below has its ports.
const START: usize = 11;

pub fn draw(f: &mut Frame, area: Rect, app: &App) {
    let absent = absent(&app.expected.ports);
    let shown = absent.len().min(area.height.into());
    let names = absent[..shown].iter();
    let names = names.map(|port| text::width(&text::clean(&port.name)));
    let room = usize::from(area.width).saturating_sub(START);
    // A long name leaves half of the room to who is there.
    let longest = names.max().unwrap_or(0).min(room / 2);
    for (i, (port, row)) in absent.iter().zip(area.rows()).enumerate() {
        let more = if i + 1 == shown && shown < absent.len() {
            format!("  and {} more ", absent.len() - shown)
        } else {
            String::new()
        };
        let (says, color) = match port.who() {
            Some(who) => (format!("Taken by {who}"), p::NEON_ORANGE),
            None => ("Nothing listens".into(), p::NEON_YELLOW),
        };
        let rest = room.saturating_sub(longest + 2 + more.len());
        let (sign, kind) = p::port_kind(port.port);
        let line = Line::from(vec![
            Span::styled(format!("   {sign} {:<5} ", port.port), kind).bold(),
            Span::styled(text::cell(&port.name, longest) + "  ", p::NEON_CYAN),
            Span::styled(text::cell(&says, rest), color),
            Span::styled(more, p::TEXT_DIM),
        ]);
        f.render_widget(line.style(Style::default().bg(p::BG_ALT)), row);
    }
}
