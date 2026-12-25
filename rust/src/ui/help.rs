//! The box with all keys and signs.

use ratatui::style::{Style, Stylize};
use ratatui::text::{Line, Span};
use ratatui::widgets::Paragraph;
use ratatui::Frame;

use super::{modal, palette as p};
use crate::app::App;
use crate::keys::KEYS;

/// What the list says in few characters.
const SIGNS: [(&str, &str); 7] = [
    ("◆ ● ○", "port <1024, <49152, above"),
    ("~Vite", "a guess by the port"),
    ("idle, 2", "no client, 2 clients"),
    ("TCP46", "on IPv4 and IPv6"),
    ("Localhost", "this computer only"),
    ("Network", "others, unless firewalled"),
    ("Internet", "anyone, by a tunnel"),
];

/// What the bar says about the ports that the project expects.
const EXPECTED: [(&str, &str); 2] = [
    ("2/5", "two of five are there"),
    ("2/5?", "fault in the setting"),
];

pub fn draw(f: &mut Frame, app: &mut App) {
    let [navigation, row, list, view] = KEYS.map(|(title, keys)| {
        let lines = keys.iter().map(|(_, key, does, _)| (*key, *does));
        section(title, lines.collect())
    });
    let blank = || vec![Line::default()];
    let signs = section("Signs", SIGNS.into());
    let expected = section("Expected ports", EXPECTED.into());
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
        " ░▒▓ HELP ▓▒░ ",
        p::NEON_CYAN,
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
    let title = Span::styled(title, Style::default().fg(p::NEON_YELLOW).bold());
    let lines = lines.into_iter().map(|(sign, meaning)| {
        let sign = format!("  {sign:<10}");
        Line::from(vec![
            Span::styled(sign, Style::default().fg(p::NEON_PINK).bold()),
            Span::styled(meaning, Style::default().fg(p::TEXT)),
        ])
    });
    std::iter::once(title.into()).chain(lines).collect()
}
