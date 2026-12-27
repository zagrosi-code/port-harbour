//! The lines above the list: the expected ports that have no server of their project.

use ratatui::layout::Rect;
use ratatui::style::{Style, Stylize};
use ratatui::text::{Line, Span};
use ratatui::Frame;

use super::{
    palette as p,
    signs::{lamp, PortState},
    text, words,
};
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
        let (state, says, color) = match port.who() {
            Some(who) => (
                PortState::Taken,
                format!("{} {who}", words::TAKEN_BY),
                p::BAD,
            ),
            None => (PortState::Missing, words::NOTHING_LISTENS.into(), p::TEXT),
        };
        let rest = room.saturating_sub(longest + 2 + more.len());
        let line = Line::from(vec![
            Span::raw("   "),
            lamp(state),
            Span::styled(format!(" {:<5} ", port.port), p::TEXT).bold(),
            Span::styled(text::cell(&port.name, longest) + "  ", p::TEXT),
            Span::styled(text::cell(&says, rest), color),
            Span::styled(more, p::TEXT_DIM),
        ]);
        f.render_widget(line.style(Style::default().bg(p::GROUND)), row);
    }
}
