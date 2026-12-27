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
use crate::expected::{absent, Port, State};

/// The columns before a name. They have the port where the list below has its ports.
const START: usize = 11;

/// The ports that have a line above the list: those without a server of their project, and then
/// those of which nobody can tell whose server is there.
pub fn told(ports: &[Port]) -> Vec<&Port> {
    let mut told = absent(ports);
    told.extend(ports.iter().filter(|port| port.state == State::Unclear));
    told
}

pub fn draw(f: &mut Frame, area: Rect, app: &App) {
    let calls = absent(&app.expected.ports).len();
    let told = told(&app.expected.ports);
    let shown = told.len().min(area.height.into());
    let names = told[..shown].iter();
    let names = names.map(|port| text::width(&text::clean(&port.name)));
    let room = usize::from(area.width).saturating_sub(START);
    // A long name leaves half of the room to who is there.
    let longest = names.max().unwrap_or(0).min(room / 2);
    for (i, (port, row)) in told.iter().zip(area.rows()).enumerate() {
        // Whoever claims nothing is left out without a word when there is no room.
        let more = if i + 1 == shown && shown < calls {
            format!("  and {} more ", calls - shown)
        } else {
            String::new()
        };
        let who = port.who().unwrap_or_default();
        let (sign, says, color) = match port.state {
            State::Taken => {
                let says = format!("{} {who}", words::TAKEN_BY);
                (lamp(PortState::Taken), says, p::BAD)
            }
            State::Missing => {
                let says = words::NOTHING_LISTENS.into();
                (lamp(PortState::Missing), says, p::TEXT)
            }
            // Nobody can tell whose server this is, so there is no lamp and no claim. One that
            // is up has no line at all.
            State::Unclear | State::Up => {
                let says = format!("{who} {}", words::LISTENS);
                (Span::raw(" "), says, p::TEXT)
            }
        };
        let rest = room.saturating_sub(longest + 2 + more.len());
        let line = Line::from(vec![
            Span::raw("   "),
            sign,
            Span::styled(format!(" {:<5} ", port.port), p::TEXT).bold(),
            Span::styled(text::cell(&port.name, longest) + "  ", p::TEXT),
            Span::styled(text::cell(&says, rest), color),
            Span::styled(more, p::TEXT_DIM),
        ]);
        f.render_widget(line.style(Style::default().bg(p::GROUND)), row);
    }
}
