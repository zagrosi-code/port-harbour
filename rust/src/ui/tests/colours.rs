//! The colors are those of the panel, and what is drawn can be seen on its ground.

use super::*;
use crate::expected::sample::port;
use crate::expected::State;
use palette as p;

fn channels(color: Color) -> [u8; 3] {
    match color {
        Color::Rgb(red, green, blue) => [red, green, blue],
        other => panic!("{other:?} has no channels"),
    }
}

/// The panel in VS Code is drawn with these.
const THEME: &str = include_str!("../../../../webview-ui/src/theme.css");

/// A color as the panel has it, in its own theme: the contrast themes come after that.
fn panel(name: &str) -> &'static str {
    let root = THEME
        .split(":root {")
        .nth(1)
        .and_then(|rest| rest.split('}').next())
        .expect("the theme of the panel");
    let value = root
        .lines()
        .find_map(|line| line.trim().strip_prefix(name)?.strip_prefix(':'))
        .expect(name);
    value.trim().trim_end_matches(';')
}

fn written(color: Color) -> String {
    let [red, green, blue] = channels(color);
    format!("#{red:02x}{green:02x}{blue:02x}")
}

/// The ratio of two colors as WCAG measures it.
fn contrast(a: Color, b: Color) -> f64 {
    let light = |color| {
        let [red, green, blue] = channels(color).map(|value| {
            let value = f64::from(value) / 255.0;
            if value <= 0.04045 {
                value / 12.92
            } else {
                ((value + 0.055) / 1.055).powf(2.4)
            }
        });
        0.2126 * red + 0.7152 * green + 0.0722 * blue
    };
    let (a, b) = (light(a), light(b));
    (a.max(b) + 0.05) / (a.min(b) + 0.05)
}

#[test]
fn the_colors_are_those_of_the_panel() {
    for (color, name) in [
        (p::GROUND, "--ground"),
        (p::PANEL, "--panel"),
        (p::LINE, "--line"),
        (p::BAR, "--button-edge"),
        (p::TEXT, "--text"),
        (p::TEXT_DIM, "--dim"),
        (p::ACCENT, "--accent"),
        (p::ON_ACCENT, "--on-accent"),
        (p::OK, "--ok"),
        (p::WARN, "--warn"),
        (p::BAD, "--bad"),
        (p::OK_GLOW, "--ok-glow"),
        (p::BAD_GLOW, "--bad-glow"),
        (p::ACCENT_GLOW, "--accent-glow"),
    ] {
        assert_eq!(written(color), panel(name), "{name}");
    }
    // Both cones are the same letter here, so idle is darker than in the panel.
    assert_eq!(written(p::CALM), "#2f9c6b");
}

/// A port that somebody else has, one with nobody, and rows in every state that can close.
fn rough_harbour() -> App {
    let mut app = harbour();
    let states = [
        "TIME_WAIT",
        "CLOSE_WAIT",
        "CLOSED",
        "FIN_WAIT_1",
        "SYN_SENT",
    ];
    for (port, state) in (40_000..).zip(states) {
        let mut c = listener(port, None, "", "");
        (c.state, c.remote) = (state.into(), "192.0.2.7:443".into());
        app.conns.push(c);
    }
    (app.listening_only, app.parts) = (false, [Show::Always; 3]);
    app.apply_filter_and_sort();
    let mut taken = port(3000, "Web app", State::Taken);
    taken.by = Some(listener(3000, None, "blog", "Flask"));
    let unclear = port(8000, "API", State::Unclear);
    app.expected.ports = vec![taken, port(8025, "Mail", State::Missing), unclear];
    app.top_procs = vec![ProcAgg {
        name: "node".into(),
        count: 4,
    }];
    app
}

/// Lines decorate and tell nothing. Every other sign needs 3, and every letter 4.5.
fn needed(cell: &Cell) -> f64 {
    let symbol = cell.symbol().chars().next().unwrap_or(' ');
    match symbol {
        '\u{2500}'..='\u{257f}' if cell.fg == p::LINE => 0.0,
        '\u{2500}'..='\u{25ff}' => 3.0,
        _ => 4.5,
    }
}

#[test]
fn every_letter_and_sign_can_be_seen_on_its_ground() {
    let kill = || KillTarget {
        start_time: 1,
        pid: 4101,
        name: "node".into(),
        port: 3000,
    };
    let states: [fn(&mut App, KillTarget); 9] = [
        |_, _| {},
        |app, _| app.cursor = 3,
        |app, _| {
            app.move_cursor(isize::MIN);
            app.toggle_fold();
        },
        |app, _| {
            (app.filter_mode, app.filter) = (true, "e".into());
            app.apply_filter_and_sort();
        },
        |app, _| app.show_help = true,
        |app, target| app.confirm_kill = Some(target),
        |app, _| app.set_toast("copied to the clipboard".into()),
        |app, _| {
            (app.paused, app.failure) = (true, Some("no more open files".into()));
            app.expected.fault = Some("settings.json is not valid JSON".into());
        },
        |app, _| {
            app.filter = "nothing has this".into();
            app.apply_filter_and_sort();
        },
    ];
    for (number, state) in states.into_iter().enumerate() {
        for size in [(140, 44), (80, 24), (50, 16)] {
            let mut app = rough_harbour();
            state(&mut app, kill());
            let drawn = screen(&mut app, size.0, size.1);
            for (i, cell) in drawn.content.iter().enumerate() {
                if cell.symbol().trim().is_empty() {
                    continue;
                }
                let (x, y) = drawn.pos_of(i);
                let ratio = match (cell.fg, cell.bg) {
                    (Color::Rgb(..), Color::Rgb(..)) => contrast(cell.fg, cell.bg),
                    // The terminal's own color may be black, on a dark ground.
                    _ => 0.0,
                };
                assert!(
                    ratio >= needed(cell),
                    "state {number} at {size:?}: {:?} at {x},{y} has {ratio:.1} of {:?} on {:?}\n{}",
                    cell.symbol(),
                    cell.fg,
                    cell.bg,
                    text(&drawn).join("\n"),
                );
            }
        }
    }
}

/// Its shape tells each state apart, and a glow says that somebody is there.
#[test]
fn each_state_has_a_lamp_of_its_own() {
    let mut app = harbour();
    let mut taker = listener(5000, None, "", "Flask");
    (taker.pid, taker.clients) = (Some(72), Some(1));
    app.conns.push(taker.clone());
    app.parts = [Show::Never; 3];
    app.apply_filter_and_sort();
    let mut port = port(5000, "Search", State::Taken);
    port.by = Some(taker);
    let missing = crate::expected::sample::port(8025, "Mail", State::Missing);
    app.expected.ports = vec![port, missing];
    let drawn = screen(&mut app, 124, 24);
    let lines = text(&drawn);
    let lamp_of = |port: &str| {
        let y = lines
            .iter()
            .position(|line| line.contains(port))
            .unwrap_or_else(|| panic!("{port} in\n{}", lines.join("\n")));
        let x = text::width(lines[y].split(port).next().unwrap()) - 2;
        let cell = &drawn[(x as u16, y as u16)];
        (cell.symbol().to_owned(), cell.fg, cell.bg)
    };
    let lamp = |shape: &str, color, glow| (shape.to_owned(), color, glow);
    // The one that is selected has its ground too.
    assert_eq!(lamp_of("3000  Next.js"), lamp("▲", p::OK, p::OK_GLOW));
    assert_eq!(lamp_of("8000  ~HTTP-dev"), lamp("▲", p::CALM, p::PANEL));
    assert_eq!(lamp_of("5000  Flask"), lamp("■", p::BAD, p::BAD_GLOW));
    assert_eq!(lamp_of("5000  Search"), lamp("■", p::BAD, p::BAD_GLOW));
    assert_eq!(lamp_of("8025  Mail"), lamp("○", p::ACCENT, p::ACCENT_GLOW));
    // Nobody can tell whether a server of datagrams has clients, but it does listen.
    assert_eq!(lamp_of("5353  ·"), lamp("▲", p::CALM, p::PANEL));
}

/// Amber falls on the chosen line, and its lamp stays as it was. Without colors all of the line
/// is reversed, the lamp too.
#[test]
fn the_chosen_line_is_ink_on_amber_beside_its_lamp() {
    let mut app = harbour();
    app.parts = [Show::Never; 3];
    let drawn = screen(&mut app, 100, 14);
    let row = 4;
    let at = |x| {
        let cell = &drawn[(x, row)];
        (cell.symbol().to_owned(), cell.fg, cell.bg)
    };
    assert_eq!(at(1), ("▶".into(), p::ON_ACCENT, p::ACCENT));
    assert_eq!(at(3), ("▲".into(), p::OK, p::OK_GLOW));
    assert_eq!(at(5), ("3".into(), p::ON_ACCENT, p::ACCENT));
    assert!((5..99).all(|x| drawn[(x, row)].bg == p::ACCENT));
    app.has_colors = false;
    let drawn = screen(&mut app, 100, 14);
    assert!((1..99).all(|x| drawn[(x, row)].modifier.contains(Modifier::REVERSED)));
}
