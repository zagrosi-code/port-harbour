//! The keys that work now, in the bar at the bottom.

use ratatui::layout::Rect;
use ratatui::style::{Style, Stylize};
use ratatui::text::Span;
use ratatui::widgets::Paragraph;
use ratatui::Frame;

use super::fitting;
use crate::app::{App, Part};
use crate::keys::{is_offered, Action, LineAction, KEYS};
use crate::ui::palette as p;

/// The order in which keys get a place in the bar at the bottom.
const BAR: [Action; 16] = [
    Action::Help,
    Action::Line(LineAction::OpenPage),
    Action::Line(LineAction::CopyAddress),
    Action::Line(LineAction::OpenFolder),
    Action::Line(LineAction::Stop),
    Action::Leave,
    Action::Line(LineAction::CopyPid),
    Action::Line(LineAction::Fold),
    Action::Filter,
    Action::Quit,
    Action::NextOrder,
    Action::Scope,
    Action::Network,
    Action::Pause,
    Action::Scan,
    Action::Toggle(Part::Details),
];

/// The keys that work now, as many as there is room for, and what the signs of the ports
/// mean.
pub(in crate::ui) fn keys(f: &mut Frame, area: Rect, app: &App) {
    let keys = if app.confirm_kill.is_some() {
        vec![("y", "confirm"), ("n", "cancel"), ("Ctrl+C", "quit")]
    } else if app.show_help {
        vec![("↑/↓", "scroll"), ("Esc", "close"), ("Ctrl+C", "quit")]
    } else if app.filter_mode {
        vec![("Enter", "apply"), ("Esc", "clear"), ("Ctrl+C", "quit")]
    } else {
        let offered = BAR.into_iter().filter(|action| is_offered(app, *action));
        let all = || KEYS.into_iter().flat_map(|(_, keys)| keys);
        let key = |action| all().find(|(actions, ..)| actions.contains(&action));
        offered
            .filter_map(key)
            .map(|(_, key, _, word)| (*key, *word))
            .collect()
    };
    let keys = keys
        .into_iter()
        .map(|(key, word)| vec![(key, p::NEON_PINK, word)]);
    let groups = keys.chain([p::PORT_KINDS.to_vec()]).map(|group| {
        let spans = group.into_iter().flat_map(|(sign, color, word)| {
            let sign = Span::styled(sign, Style::default().fg(color).bold());
            [sign, Span::raw(format!(" {word}  "))]
        });
        spans.collect()
    });
    let para = Paragraph::new(fitting(groups.collect(), area))
        .style(Style::default().bg(p::BG_ALT).fg(p::TEXT_DIM));
    f.render_widget(para, area);
}
