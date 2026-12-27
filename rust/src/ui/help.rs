//! The box with all keys and signs.

use ratatui::style::{Style, Stylize};
use ratatui::text::{Line, Span};
use ratatui::widgets::Paragraph;
use ratatui::Frame;

use super::{
    modal, palette as p,
    signs::{lamp, PortState},
    words,
};
use crate::app::App;
use crate::keys::KEYS;

/// What the list says in few characters.
const SIGNS: [(&str, &str); 6] = [
    ("~Vite", "a guess by the port"),
    ("idle, 2", "no client, 2 clients"),
    ("TCP46", "on IPv4 and IPv6"),
    ("Localhost", "this computer only"),
    ("Network", "others, unless firewalled"),
    ("Internet", "anyone, by a tunnel"),
];

/// What the bar says about the ports that the project expects.
const EXPECTED: [(&str, &str); 2] = [
    ("2/5", "two of five are up"),
    ("2/5?", "fault in the setting"),
];

pub fn draw(f: &mut Frame, app: &mut App) {
    let [navigation, row, list, view] = KEYS.map(|(title, keys)| {
        let lines = keys.iter().map(|(_, key, does, _)| (*key, *does));
        section(title, lines.collect())
    });
    let blank = || vec![Line::default()];
    let mut signs = section("Signs", SIGNS.into());
    let mut expected = section("Expected ports", EXPECTED.into());
    let servers = [PortState::Connected, PortState::Idle];
    let named = format!("{}, {}", words::CONNECTED, words::IDLE);
    signs.insert(1, lamps(servers, named));
    let calls = [PortState::Taken, PortState::Missing];
    let named = format!("{}, {}", words::TAKEN, words::MISSING);
    expected.insert(1, lamps(calls, named));
    let left = [navigation, blank(), row, blank(), signs].concat();
    let right = [list, blank(), view, blank(), expected].concat();

    let width = |lines: &[Line]| lines.iter().map(Line::width).max().unwrap_or(0);
    let middle = width(&left) + 2;
    let is_wide = usize::from(f.area().width) >= modal::EDGES + middle + width(&right);
    let lines = if is_wide {
        let mut lines = left;
        for (line, right) in lines.iter_mut().zip(right) {
            line.push_span(" ".repeat(middle - line.width()));
            line.extend(right);
        }
        lines
    } else {
        [left, blank(), right].concat()
    };
    let inner = modal::open(
        f,
        &format!(" {} ", words::HELP),
        p::ACCENT,
        width(&lines),
        lines.len(),
    );
    // The end of the text is the lowest that one can go.
    let hidden = lines.len().saturating_sub(inner.height.into());
    app.help_offset = app.help_offset.min(hidden);
    let lines: Vec<_> = lines.into_iter().skip(app.help_offset).collect();
    f.render_widget(Paragraph::new(lines), inner);
}

fn section(title: &'static str, lines: Vec<(&'static str, &'static str)>) -> Vec<Line<'static>> {
    let title = Span::styled(title, Style::default().fg(p::ACCENT).bold());
    let lines = lines.into_iter().map(|(sign, meaning)| {
        let sign = format!("  {sign:<10}");
        Line::from(vec![
            Span::styled(sign, Style::default().fg(p::ACCENT).bold()),
            Span::styled(meaning, Style::default().fg(p::TEXT)),
        ])
    });
    std::iter::once(title.into()).chain(lines).collect()
}

/// Two lamps and what they say, in the columns of the signs above.
fn lamps([first, second]: [PortState; 2], meaning: String) -> Line<'static> {
    Line::from(vec![
        Span::raw("  "),
        lamp(first),
        Span::raw(" "),
        lamp(second),
        Span::raw("       "),
        Span::styled(meaning, p::TEXT),
    ])
}
