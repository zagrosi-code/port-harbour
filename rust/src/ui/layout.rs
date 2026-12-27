//! Who gets how much of the window. The list comes first, then the details.

use ratatui::layout::{Constraint, Layout, Rect};

use super::expected::told;
use crate::app::{App, Part, Show};

/// The parts with their lines, and how many rows the list keeps beside them.
const PARTS: [(Part, u16, u16); 3] = [
    // Its upper edge is the lower one of the list.
    (Part::Details, super::details::LINES + 1, 8),
    (Part::Totals, 9, 13),
    (Part::Banner, 5, 13),
];

/// The rows that the list keeps beside a part that the user asked for.
const FEW: u16 = 5;

const LEAST_WIDTH: u16 = 50;

/// What is not shown has no lines.
pub struct Areas {
    pub banner: Rect,
    pub state: Rect,
    pub totals: Rect,
    pub expected: Rect,
    pub filter: Rect,
    pub list: Rect,
    pub details: Rect,
    pub keys: Rect,
}

pub fn areas(window: Rect, app: &App) -> Areas {
    let is_filtered = app.filter_mode || !app.filter.is_empty();
    let filter = if is_filtered { 3 } else { 0 };
    // Two bars, and the titles and the edges of the list.
    let mut rows = window.height.saturating_sub(2 + 3 + filter);
    let mut heights = [0; 3];
    for show in [Show::Always, Show::IfRoom] {
        for (part, lines, enough) in PARTS {
            if app.parts[part as usize] != show {
                continue;
            }
            let least = if show == Show::Always { FEW } else { enough };
            if window.width >= LEAST_WIDTH && rows >= lines + least {
                rows -= lines;
                heights[part as usize] = lines;
            } else if show == Show::IfRoom {
                // What is left goes to the list, not to a part that matters less.
                break;
            }
        }
    }
    let [details, totals, banner] = heights;
    // This comes from the list alone. A server that stops must not make a part disappear.
    let told = told(&app.expected.ports).len() as u16;
    let expected = told.min(rows / 3);
    let shared_edge = u16::from(details > 0);
    // What is not as it should be comes before all counts.
    let [banner, state, expected, totals, filter, list, details, keys] = Layout::vertical([
        Constraint::Length(banner),
        Constraint::Length(1),
        Constraint::Length(expected),
        Constraint::Length(totals),
        Constraint::Length(filter),
        Constraint::Fill(1),
        Constraint::Length(details + shared_edge),
        Constraint::Length(1),
    ])
    .areas(window);
    Areas {
        banner,
        state,
        totals,
        expected,
        filter,
        list,
        details,
        keys,
    }
}

/// Whether the selected row was drawn. It is, as soon as the list has a line between its
/// edges.
pub fn shows_rows(app: &App) -> bool {
    areas(app.window, app).list.height > 2
}

/// Whether `part` was drawn, and will be if nothing changes.
pub fn is_drawn(app: &App, part: Part) -> bool {
    let areas = areas(app.window, app);
    let area = match part {
        Part::Details => areas.details,
        Part::Totals => areas.totals,
        Part::Banner => areas.banner,
    };
    !area.is_empty()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::expected::sample::port;
    use crate::expected::State;

    /// The rows of the list and which parts are beside it.
    fn share(app: &App, width: u16, height: u16) -> (u16, String) {
        let areas = areas(Rect::new(0, 0, width, height), app);
        let parts = [
            ("d", areas.details),
            ("t", areas.totals),
            ("b", areas.banner),
        ];
        let shown = parts.iter().filter(|(_, area)| !area.is_empty());
        let names = shown.map(|(name, _)| *name).collect();
        // The list draws its lower edge only without the pane.
        let edges = if areas.details.is_empty() { 3 } else { 2 };
        (areas.list.height.saturating_sub(edges), names)
    }

    #[test]
    fn the_list_comes_first_then_the_details() {
        let mut app = App::new();
        for (width, height, rows, parts) in [
            (80, 24, 13, "d"),
            (80, 19, 8, "d"),
            (80, 18, 13, ""),
            (49, 24, 19, ""),
            (50, 24, 13, "d"),
            (80, 32, 21, "d"),
            (80, 33, 13, "dt"),
            (80, 38, 13, "dtb"),
            (200, 60, 35, "dtb"),
            (80, 6, 1, ""),
        ] {
            let expected = (rows, parts.to_owned());
            assert_eq!(share(&app, width, height), expected, "{width}x{height}");
        }
        app.filter_mode = true;
        assert_eq!(share(&app, 80, 24), (10, "d".into()));
        app.filter_mode = false;

        app.parts[Part::Details as usize] = Show::Never;
        assert_eq!(share(&app, 80, 24), (19, "".into()));
        // What the user asks for goes before the rest.
        app.parts = [Show::IfRoom, Show::Always, Show::IfRoom];
        assert_eq!(share(&app, 80, 24), (10, "t".into()));
        assert_eq!(share(&app, 80, 19), (5, "t".into()));
        assert_eq!(share(&app, 80, 18), (13, "".into()));
        app.parts[Part::Banner as usize] = Show::Always;
        assert_eq!(share(&app, 80, 24), (5, "tb".into()));
    }

    #[test]
    fn missing_expected_ports_leave_two_thirds_to_the_list_and_every_part_in_place() {
        let mut app = App::new();
        for (height, lines, rows, parts) in [
            (7, 0, 2, ""),
            (8, 1, 2, ""),
            (18, 4, 9, ""),
            (19, 2, 6, "d"),
            (24, 4, 9, "d"),
            (33, 4, 9, "dt"),
            (60, 11, 24, "dtb"),
        ] {
            app.expected.ports.clear();
            let alone = (rows + lines, parts.to_owned());
            assert_eq!(share(&app, 80, height), alone, "{height}");
            let missing = (3000..3050).map(|number| port(number, "", State::Missing));
            app.expected.ports.extend(missing);
            assert_eq!(share(&app, 80, height), (rows, alone.1), "{height}");
        }
        app.expected.ports.truncate(2);
        app.expected.ports.push(port(81, "", State::Up));
        assert_eq!(share(&app, 80, 60), (33, "dtb".into()));
        // Of one that may be there, a line tells too.
        app.expected.ports.push(port(80, "", State::Unclear));
        assert_eq!(share(&app, 80, 60), (32, "dtb".into()));
    }
}
