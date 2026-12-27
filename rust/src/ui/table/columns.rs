//! The columns of the list, and where each one comes.

use ratatui::layout::{Constraint, Layout, Rect};

use crate::app::App;

/// The title of each column, and how wide the list is where it comes. The second width is for a
/// list with connections: they have no load, and only their ends tell them apart.
pub(super) const COLUMNS: [(&str, u16, u16); 12] = [
    ("  PORT", 0, 0),
    ("SERVICE / HINT", 0, 0),
    ("PROJECT / PROCESS", 0, 0),
    ("REACH", 46, 46),
    ("  CPU", 54, 126),
    (" MEMORY", 62, 132),
    ("STATE", 78, 60),
    ("PROTO", 84, 66),
    ("PID", 92, 78),
    ("USER", 103, 89),
    ("LOCAL", 121, 107),
    ("REMOTE", 132, 118),
];

pub(super) const CPU: usize = 4;

/// What the percentages of a list with this width mean, if it shows them.
pub(in crate::ui) fn cpu_note(width: u16, app: &App) -> Option<&'static str> {
    let has_any = !app.lines.is_empty() && fits(CPU, width, app);
    has_any.then_some(" 100% is one core ")
}

/// Whether a list with this width has room for a column.
fn fits(column: usize, width: u16, app: &App) -> bool {
    let (_, servers, connections) = COLUMNS[column];
    // Whoever sorts by the load wants to see it.
    let has_ends_first = has_remote(app) && !app.sort_key.is_by_load();
    width >= if has_ends_first { connections } else { servers }
}

/// Listeners have no other end.
fn has_remote(app: &App) -> bool {
    !app.listening_only && !app.network_only
}

/// The place of each column in `list`. Those that do not fit have no width.
pub(super) fn columns(list: Rect, app: &App) -> [Rect; 12] {
    let (rest, wide) = (Constraint::Fill(1), list.width > 38);
    let widths = [
        Constraint::Length(7),
        if wide { Constraint::Length(14) } else { rest },
        rest,
        Constraint::Length(9),
        Constraint::Length(5),
        Constraint::Length(7),
        Constraint::Length(11),
        Constraint::Length(5),
        Constraint::Length(7),
        Constraint::Length(10),
        // This holds 127.0.0.1 with any port.
        Constraint::Min(15),
        if has_remote(app) {
            rest
        } else {
            Constraint::Length(6)
        },
    ];
    let cells = Rect {
        x: list.x + 2.min(list.width),
        width: list.width.saturating_sub(2),
        ..list
    };
    let shown = (0..COLUMNS.len()).filter(|&column| fits(column, list.width, app));
    let shown: Vec<_> = shown.collect();
    let widths = shown.iter().map(|&column| widths[column]);
    let areas = Layout::horizontal(widths).spacing(1).split(cells);
    let mut columns = [Rect::default(); 12];
    for (column, area) in shown.into_iter().zip(areas.iter()) {
        columns[column] = *area;
    }
    columns
}
