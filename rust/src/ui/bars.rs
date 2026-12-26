//! The banner, the state bar, the filter box and the bar with the keys.

use ratatui::layout::{Alignment, Rect};
use ratatui::style::{Modifier, Style, Stylize};
use ratatui::text::{Line, Span};
use ratatui::widgets::Paragraph;
use ratatui::Frame;

use super::{fact, neon_block, palette as p, text};
use crate::app::{App, Part};
use crate::expected::count_present;
use crate::keys::{is_offered, Action, LineAction, KEYS};
use crate::units;

const BANNER: [&str; 5] = [
    "█▀█ █▀█ █▀█ ▀█▀   █ █ ▄▀▄ █▀█ █▀▄ █▀█ █ █ █▀█",
    "█▀▀ █▄█ █▀▄  █    █▀█ █▀█ █▀▄ █▄█ █▄█ █▄█ █▀▄",
    "",
    "░▒▓ live port radar ▓▒░",
    "",
];

const SCAN_GLYPHS: [&str; 4] = ["◢", "◣", "◤", "◥"];

pub fn banner(f: &mut Frame, area: Rect, app: &App) {
    let phase = (app.tick / 2) as usize;
    let cols = [p::NEON_PINK, p::NEON_CYAN, p::NEON_PURPLE, p::NEON_GREEN];
    let mut lines: Vec<Line> = Vec::new();
    for (i, raw) in BANNER.iter().enumerate() {
        let style = Style::default()
            .fg(cols[(i + phase) % cols.len()])
            .add_modifier(Modifier::BOLD);
        lines.push(Line::from(Span::styled((*raw).to_string(), style)));
    }
    let para = Paragraph::new(lines)
        .alignment(Alignment::Center)
        .style(Style::default().bg(p::BG));
    f.render_widget(para, area);
}

pub fn state(f: &mut Frame, area: Rect, app: &App) {
    let mode = mode(app);
    let mut facts = Vec::new();
    // Why the list is old comes first, because a narrow window has no room for the end.
    if let Some(reason) = &app.failure {
        let room = usize::from(area.width).saturating_sub(width(&mode) + 1);
        let failure = text::cut(&format!("scan failed: {reason}"), room);
        facts.push(fact("", failure, p::NEON_RED));
    }
    let ports = &app.expected.ports;
    let has_fault = app.expected.fault.is_some();
    if has_fault || !ports.is_empty() {
        let present = count_present(ports);
        let mut count = match ports.len() {
            0 => String::new(),
            all => format!("{present}/{all}"),
        };
        // What is wrong was told only once, and the next key took it away.
        if has_fault {
            count.push('?');
        }
        let color = if has_fault || present < ports.len() {
            p::NEON_YELLOW
        } else {
            p::NEON_GREEN
        };
        facts.push(fact("expected=", count, color));
    }
    let scope = if app.network_only {
        "NETWORK"
    } else if app.listening_only {
        "LISTEN"
    } else {
        "ALL"
    };
    let is_falling = app.sort_reverse != app.sort_key.starts_with_largest();
    let arrow = if is_falling { "▼" } else { "▲" };
    let sort = format!("{} {arrow}", app.sort_key.label());
    facts.extend([
        fact("scope=", scope.into(), p::NEON_CYAN),
        fact("sort=", sort, p::NEON_YELLOW),
        fact("rows=", app.matches.to_string(), p::NEON_PINK),
    ]);
    facts.push(scan(app));
    if !app.filter.is_empty() {
        let filter = format!("filter='{}'", text::clean(&app.filter));
        let style = Style::default().fg(p::NEON_PURPLE).italic();
        facts.push(vec![Span::styled(filter, style)]);
    }
    for fact in &mut facts {
        fact.push(Span::raw("  "));
    }
    facts.insert(0, mode);
    let para = Paragraph::new(fitting(facts, area)).style(Style::default().bg(p::BG_ALT));
    f.render_widget(para, area);
}

/// Whether the view is live. A scan that takes so long that the list grows old is told here too,
/// where every window has room for it. With the spaces after it, all of that has one width, so
/// nothing behind it moves.
fn mode(app: &App) -> Vec<Span<'static>> {
    // While paused, the list waits only for a scan that somebody asked for.
    let awaited = app.running.as_ref().filter(|r| r.asked || !app.paused);
    let millis = awaited.map_or(0, |r| r.since.elapsed().as_millis() as u64);
    let (text, color) = if millis >= 1_000 {
        (format!("scanning {}", units::age(millis)), p::NEON_YELLOW)
    } else if app.paused {
        ("PAUSED".into(), p::NEON_RED)
    } else {
        (format!("LIVE {}", time(app.interval_ms)), p::NEON_GREEN)
    };
    let sign = if app.paused {
        "◼"
    } else {
        SCAN_GLYPHS[(app.tick as usize) % SCAN_GLYPHS.len()]
    };
    fact("", format!("{sign} {text:<12} "), color)
}

/// The scan that someone waits for, or how long the last one took.
fn scan(app: &App) -> Vec<Span<'static>> {
    let is_awaited = app.scan_at.is_some() || app.running.as_ref().is_some_and(|r| r.asked);
    let (text, color) = if is_awaited {
        ("scanning".into(), p::NEON_YELLOW)
    } else {
        let last = app.last_scan_ms.try_into().unwrap_or(u64::MAX);
        (format!("scan {}", time(last)), p::TEXT_DIM)
    };
    vec![Span::styled(format!("{text:<11}"), color)]
}

/// A time in six characters, at least up to a day, so that nothing behind it moves.
fn time(millis: u64) -> String {
    let text = if millis < 10_000 {
        format!("{millis}ms")
    } else {
        format!("{}s", millis / 1_000)
    };
    format!("{text:>6}")
}

fn width(spans: &[Span]) -> usize {
    spans.iter().map(Span::width).sum()
}

/// As many of the `groups` as one line has room for, each of them whole. Every one has two
/// spaces at its end.
fn fitting(groups: Vec<Vec<Span<'static>>>, area: Rect) -> Line<'static> {
    let mut line = Line::raw(" ");
    for group in groups {
        // The last two spaces need no room.
        if line.width() + width(&group) > usize::from(area.width) + 2 {
            break;
        }
        line.extend(group);
    }
    line
}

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
    // The end stays in view, because that is where the user types.
    let room = usize::from(inner.width).saturating_sub(3);
    let text = Line::from(vec![
        Span::styled("▶ ", Style::default().fg(p::NEON_PINK).bold()),
        Span::styled(
            text::cut_start(&app.filter, room),
            Style::default().fg(p::NEON_CYAN).bold(),
        ),
        Span::styled(
            if app.filter_mode { "▌" } else { "" },
            Style::default().fg(p::NEON_PINK),
        ),
    ]);
    f.render_widget(Paragraph::new(text), inner);
}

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
pub fn keys(f: &mut Frame, area: Rect, app: &App) {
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
