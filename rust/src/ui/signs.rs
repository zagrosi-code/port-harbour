//! What each state looks like in one cell. Its shape tells it apart without any color.

use ratatui::style::{Style, Stylize};
use ratatui::text::Span;

use super::palette as p;

/// What there is to know about a port at a glance.
#[derive(Clone, Copy)]
pub enum PortState {
    Taken,
    Missing,
    Connected,
    Idle,
}

/// The lamp of a state: a can where somebody else has the port, a ring where nothing listens,
/// and a cone for a server, brighter and with a glow while it has clients.
pub fn lamp(state: PortState) -> Span<'static> {
    match state {
        PortState::Taken => Span::styled("■", Style::default().fg(p::BAD).bg(p::BAD_GLOW)),
        PortState::Missing => Span::styled(
            "○",
            Style::default().fg(p::ACCENT).bg(p::ACCENT_GLOW).bold(),
        ),
        PortState::Connected => Span::styled("▲", Style::default().fg(p::OK).bg(p::OK_GLOW)),
        PortState::Idle => Span::styled("▲", p::CALM),
    }
}
