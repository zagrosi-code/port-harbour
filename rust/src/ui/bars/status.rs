//! The state bar.

use ratatui::layout::Rect;
use ratatui::style::{Style, Stylize};
use ratatui::text::Span;
use ratatui::widgets::Paragraph;
use ratatui::Frame;

use super::{fitting, width};
use crate::app::App;
use crate::expected::{count_present, State};
use crate::ui::{fact, palette as p, text, words};
use crate::units;

const SCAN_GLYPHS: [&str; 4] = ["◢", "◣", "◤", "◥"];

pub(in crate::ui) fn state(f: &mut Frame, area: Rect, app: &App) {
    let mode = mode(app);
    let mut facts = Vec::new();
    // Why the list is old comes first, because a narrow window has no room for the end.
    if let Some(reason) = &app.failure {
        let room = usize::from(area.width).saturating_sub(width(&mode) + 1);
        let failure = text::cut(&format!("scan failed: {reason}"), room);
        facts.push(fact("", failure, p::BAD));
    }
    let ports = &app.expected.ports;
    let has_fault = app.expected.fault.is_some();
    if has_fault || !ports.is_empty() {
        let present = count_present(ports);
        let up = ports.iter().filter(|port| port.state == State::Up).count();
        let mut count = match ports.len() {
            0 => String::new(),
            all => format!("{up}/{all}"),
        };
        // What is wrong was told only once, and the next key took it away.
        if has_fault {
            count.push('?');
        }
        // Of the others that are there, nobody can tell whose server it is. Where there is no
        // room to say so, the number of those that are surely up stays.
        let label = "expected=";
        let unclear = present - up;
        if unclear > 0 {
            let may_be = format!(", {unclear} {}", words::MAY_BE);
            let before: usize = facts.iter().map(|fact| width(fact) + 2).sum();
            let used = 1 + width(&mode) + before + label.len() + count.len();
            if used + may_be.len() <= area.width.into() {
                count += &may_be;
            }
        }
        let color = if has_fault || present < ports.len() {
            p::WARN
        } else if unclear > 0 {
            p::TEXT
        } else {
            p::OK
        };
        facts.push(fact(label, count, color));
    }
    let scope = if app.network_only {
        "NETWORK"
    } else if app.listening_only {
        "LISTEN"
    } else {
        "ALL"
    };
    let is_falling = app.sort_reverse != app.sort_key.is_by_load();
    let arrow = if is_falling { "▼" } else { "▲" };
    let sort = format!("{} {arrow}", app.sort_key.label());
    facts.extend([
        fact("scope=", scope.into(), p::ACCENT),
        fact("sort=", sort, p::TEXT),
        fact("rows=", app.matches.to_string(), p::TEXT),
    ]);
    facts.push(scan(app));
    if !app.filter.is_empty() {
        let filter = format!("filter='{}'", text::clean(&app.filter));
        let style = Style::default().fg(p::TEXT).italic();
        facts.push(vec![Span::styled(filter, style)]);
    }
    for fact in &mut facts {
        fact.push(Span::raw("  "));
    }
    facts.insert(0, mode);
    let para = Paragraph::new(fitting(facts, area)).style(Style::default().bg(p::GROUND));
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
        (format!("scanning {}", units::age(millis)), p::WARN)
    } else if app.paused {
        ("PAUSED".into(), p::BAD)
    } else {
        (format!("LIVE {}", time(app.interval_ms)), p::OK)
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
        ("scanning".into(), p::WARN)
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
