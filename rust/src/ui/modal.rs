//! Boxes drawn over the list.

use ratatui::layout::Rect;
use ratatui::style::{Color, Style, Stylize};
use ratatui::text::{Line, Span};
use ratatui::widgets::{Block, BorderType, Clear, Padding, Paragraph};
use ratatui::Frame;

use super::{palette as p, text, words};
use crate::terminate::{KillTarget, TERMINATION_LABEL};

/// The columns of both edges with the space beside them.
pub const EDGES: usize = 4;

/// No line gets longer than this, so that it is easy to read.
const LONGEST: usize = 60;

/// Asks before a process is stopped.
pub fn kill(f: &mut Frame, target: &KillTarget) {
    let question = format!("{TERMINATION_LABEL} → PID {} ({})", target.pid, target.name);
    let mut lines: Vec<_> = wrap(f, &question)
        .into_iter()
        .map(|line| Line::styled(line, Style::default().fg(p::WARN).bold()))
        .collect();
    let port = format!("holding {} {}", words::PORT, target.port);
    lines.push(Line::styled(port, Style::default().fg(p::TEXT_DIM)));
    let keys = vec![
        Span::styled("[Y]", Style::default().fg(p::BAD).bold()),
        Span::raw(" confirm   "),
        Span::styled("[N/Esc]", Style::default().fg(p::ACCENT).bold()),
        Span::raw(" cancel"),
    ];
    lines.push(keys.into());
    // Empty lines are for windows that have room for them.
    if usize::from(f.area().height) >= lines.len() + 6 {
        lines.insert(lines.len() - 1, Line::default());
        lines.insert(0, Line::default());
    }
    let width = lines.iter().map(Line::width).max().unwrap_or(0);
    let inner = open(
        f,
        &format!(" ⚠  {} ", words::KILL),
        p::BAD,
        width,
        lines.len(),
    );
    f.render_widget(Paragraph::new(lines).centered(), inner);
}

/// Shows a notice above the keys.
pub fn toast(f: &mut Frame, msg: &str) {
    let lines = wrap(f, msg);
    let width = lines
        .iter()
        .map(|line| text::width(line))
        .max()
        .unwrap_or(0);
    let area = f.area();
    let (width, height) = (size(width + EDGES), size(lines.len() + 2));
    let place = Rect {
        x: area.right().saturating_sub(width + 2),
        y: area.bottom().saturating_sub(height + 1),
        width,
        height,
    };
    let block = Block::bordered()
        .border_type(BorderType::Plain)
        .border_style(Style::default().fg(p::WARN))
        .style(Style::default().bg(p::GROUND).fg(p::TEXT));
    let inner = frame(f, place, block);
    let lines: Vec<_> = lines.into_iter().map(Line::raw).collect();
    let style = Style::default().fg(p::WARN).bold();
    f.render_widget(Paragraph::new(lines).style(style), inner);
}

/// Draws an empty box in the middle of the window. It has room for `lines` of `width`
/// columns, or for as many as fit. Returns its inside.
pub fn open(f: &mut Frame, title: &str, color: Color, width: usize, lines: usize) -> Rect {
    let area = f.area();
    let (width, height) = (size(width + EDGES), size(lines + 2));
    let place = Rect {
        x: area.width.saturating_sub(width) / 2,
        y: area.height.saturating_sub(height) / 2,
        width,
        height,
    };
    let style = Style::default().fg(color).bold();
    let block = Block::bordered()
        .border_type(BorderType::Plain)
        .border_style(style)
        .title(Span::styled(title, style))
        .style(Style::default().bg(p::GROUND).fg(p::TEXT));
    frame(f, place, block)
}

/// Draws `block` over whatever is in the part of `area` that is on the screen.
fn frame(f: &mut Frame, area: Rect, block: Block) -> Rect {
    let area = area.intersection(f.area());
    f.render_widget(Clear, area);
    if let Some(x) = area.x.checked_sub(1) {
        for row in area.rows() {
            // A wide character that ends in `area` would cover the left edge of the box.
            let cell = &mut f.buffer_mut()[(x, row.y)];
            if text::width(cell.symbol()) > 1 {
                cell.set_symbol(" ");
            }
        }
    }
    let block = block.padding(Padding::horizontal(1));
    let inner = block.inner(area);
    f.render_widget(block, area);
    inner
}

/// `text` in lines that a box can hold.
fn wrap(f: &Frame, text: &str) -> Vec<String> {
    let room = usize::from(f.area().width).saturating_sub(EDGES + 2);
    text::wrap(text, room.min(LONGEST))
}

fn size(cells: usize) -> u16 {
    cells.try_into().unwrap_or(u16::MAX)
}
