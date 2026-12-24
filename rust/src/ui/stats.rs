//! The totals, history and top process panels.

use ratatui::layout::{Constraint, Direction, Layout, Rect};
use ratatui::style::{Style, Stylize};
use ratatui::symbols;
use ratatui::text::{Line, Span};
use ratatui::widgets::{Paragraph, Sparkline, Wrap};
use ratatui::Frame;

use super::{neon_block, palette as p, text};
use crate::app::App;

pub fn draw(f: &mut Frame, area: Rect, app: &App) {
    // Numbers and names need their columns more than the history.
    let (left, right) = if area.width < 100 { (27, 30) } else { (32, 40) };
    let cols = Layout::default()
        .direction(Direction::Horizontal)
        .constraints([
            Constraint::Length(left),
            Constraint::Fill(1),
            Constraint::Length(right),
        ])
        .split(area);

    counts(f, cols[0], app);
    spark(f, cols[1], app);
    top(f, cols[2], app);
}

fn counts(f: &mut Frame, area: Rect, app: &App) {
    let block = neon_block("STATS", p::FRAME);
    let inner = block.inner(area);
    f.render_widget(block, area);

    let now = app.conns.len() as u64;
    let lines = vec![
        Line::from(vec![
            Span::styled("TOTAL  ", Style::default().fg(p::TEXT_DIM)),
            Span::styled(
                format!("{now:>4}"),
                Style::default().fg(p::NEON_CYAN).bold(),
            ),
            Span::styled("   PEAK ", Style::default().fg(p::TEXT_DIM)),
            Span::styled(
                format!("{}", app.peak_total),
                Style::default().fg(p::NEON_PINK).bold(),
            ),
        ]),
        Line::from(vec![
            Span::styled("TCP    ", Style::default().fg(p::TEXT_DIM)),
            Span::styled(
                format!("{:>4}", app.tcp_count),
                Style::default().fg(p::NEON_GREEN).bold(),
            ),
            Span::styled("   UDP  ", Style::default().fg(p::TEXT_DIM)),
            Span::styled(
                format!("{}", app.udp_count),
                Style::default().fg(p::NEON_ORANGE).bold(),
            ),
        ]),
        Line::from(vec![
            Span::styled("LISTEN ", Style::default().fg(p::TEXT_DIM)),
            Span::styled(
                format!("{:>4}", app.listen_count),
                Style::default().fg(p::NEON_GREEN).bold(),
            ),
            Span::styled("   EST  ", Style::default().fg(p::TEXT_DIM)),
            Span::styled(
                format!("{}", app.estab_count),
                Style::default().fg(p::NEON_CYAN).bold(),
            ),
        ]),
        Line::from(vec![
            Span::styled("PROCS  ", Style::default().fg(p::TEXT_DIM)),
            Span::styled(
                format!("{:>4}", app.top_procs.len()),
                Style::default().fg(p::NEON_PURPLE).bold(),
            ),
            Span::styled("   IPv6 ", Style::default().fg(p::TEXT_DIM)),
            Span::styled(
                format!("{}", app.ipv6_count),
                Style::default().fg(p::NEON_YELLOW).bold(),
            ),
        ]),
    ];
    let para = Paragraph::new(lines).wrap(Wrap { trim: false });
    f.render_widget(para, inner);
}

fn spark(f: &mut Frame, area: Rect, app: &App) {
    let block = neon_block("HISTORY", p::NEON_CYAN);
    let inner = block.inner(area);
    f.render_widget(block, area);

    let split = Layout::default()
        .direction(Direction::Vertical)
        .constraints([Constraint::Length(1), Constraint::Min(1)])
        .split(inner);

    let now = app.conns.len();
    let max_h = app
        .hist_total
        .iter()
        .copied()
        .max()
        .unwrap_or(1)
        .max(app.peak_total)
        .max(1);
    let label = Line::from(vec![
        Span::styled("now ", Style::default().fg(p::TEXT_DIM)),
        Span::styled(format!("{now}"), Style::default().fg(p::NEON_CYAN).bold()),
        Span::styled("  max ", Style::default().fg(p::TEXT_DIM)),
        Span::styled(format!("{max_h}"), Style::default().fg(p::NEON_PINK).bold()),
        Span::styled("  span ", Style::default().fg(p::TEXT_DIM)),
        Span::styled(
            format!(
                "{}s",
                (app.hist_total.len() as u128 * u128::from(app.interval_ms)) / 1000
            ),
            Style::default().fg(p::NEON_YELLOW),
        ),
    ]);
    f.render_widget(Paragraph::new(label), split[0]);

    let data: Vec<u64> = app.hist_total.iter().copied().collect();
    let spark = Sparkline::default()
        .data(&data)
        .max(max_h)
        .style(Style::default().fg(p::NEON_CYAN))
        .bar_set(symbols::bar::NINE_LEVELS);
    f.render_widget(spark, split[1]);
}

fn top(f: &mut Frame, area: Rect, app: &App) {
    let block = neon_block("TOP PROCS", p::NEON_PINK);
    let inner = block.inner(area);
    f.render_widget(block, area);

    let max = app.top_procs.first().map(|t| t.count).unwrap_or(1).max(1);
    let bar_width = inner.width.saturating_sub(20) as usize;
    let mut lines: Vec<Line> = Vec::new();
    for (i, t) in app.top_procs.iter().enumerate() {
        let frac = (t.count as f32 / max as f32).clamp(0.0, 1.0);
        let cells = ((frac * bar_width as f32).round() as usize).max(1);
        let bar = "█".repeat(cells);
        let pad = " ".repeat(bar_width.saturating_sub(cells));
        let color = p::rotating_neon(i);
        lines.push(Line::from(vec![
            Span::styled(
                text::cell(&t.name, 10) + " ",
                Style::default().fg(p::TEXT).bold(),
            ),
            Span::styled(bar, Style::default().fg(color)),
            Span::raw(pad),
            Span::styled(
                format!(" {:>3}", t.count),
                Style::default().fg(color).bold(),
            ),
        ]));
    }
    if lines.is_empty() {
        lines.push(Line::from(Span::styled(
            "no data",
            Style::default().fg(p::TEXT_DIM),
        )));
    }
    f.render_widget(Paragraph::new(lines), inner);
}
