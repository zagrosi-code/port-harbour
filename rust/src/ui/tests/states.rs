//! What tells the states apart, with colors and without.

use super::*;

#[test]
fn bar_and_filter_box_follow_the_state() {
    let mut app = harbour();
    app.parts = [Show::Never; 3];
    (app.paused, app.listening_only, app.sort_reverse) = (true, false, true);
    (app.filter_mode, app.filter) = (true, "tea".into());
    let typed = screen(&mut app, 90, 14);
    // Amber is where the keyboard is.
    assert_eq!((typed[(1, 2)].fg, typed[(0, 1)].fg), (p::ACCENT, p::ACCENT));
    let drawn = text(&typed);
    assert_eq!(
        drawn[0],
        " ◼ PAUSED       scope=ALL  sort=project ▼  rows=7  scan   42ms  filter='tea'"
    );
    assert!(drawn[1].starts_with("┌ Filter (Esc to clear, Enter to apply) ─"));
    assert!(drawn[2].starts_with("│▶ tea▌ "));
    app.filter_mode = false;
    app.network_only = true;
    let applied = screen(&mut app, 90, 14);
    assert_eq!((applied[(1, 2)].fg, applied[(0, 1)].fg), (p::TEXT, p::LINE));
    let drawn = text(&applied);
    assert!(drawn[0].starts_with(" ◼ PAUSED       scope=NETWORK  sort=project ▼"));
    assert!(drawn[1].starts_with("┌ Filter ─"));
    assert!(drawn[2].starts_with("│▶ tea "));
}

#[test]
fn the_states_have_the_words_of_the_panel() {
    let signs = include_str!("../../../../webview-ui/src/signs.ts");
    let named = signs
        .split("STATE_WORDS")
        .nth(1)
        .and_then(|rest| rest.split('}').next())
        .expect("the words of the states");
    for (state, word) in [
        ("missing", words::MISSING),
        ("idle", words::IDLE),
        ("connected", words::CONNECTED),
        ("taken", words::TAKEN),
    ] {
        assert!(named.contains(&format!("{state}: \"{word}\"")), "{word}");
    }
    let nobody = include_str!("../../../../src/expected.ts");
    let line = format!("NOBODY = \"{}\";", words::NOTHING_LISTENS);
    assert!(nobody.contains(&line), "{line}");
}

#[test]
fn without_colors_signs_words_and_a_reversed_line_remain() {
    let mut app = harbour();
    app.has_colors = false;
    let drawn = screen(&mut app, 124, 24);
    let plain = |cell: &Cell| (cell.fg, cell.bg) == (Color::Reset, Color::Reset);
    assert!(drawn.content.iter().all(plain));
    let is_reversed = |y: u16| {
        let mut cells = (1..123).map(|x| drawn[(x, y)].modifier);
        cells.all(|modifier| modifier.contains(Modifier::REVERSED))
    };
    let reversed: Vec<_> = (0..24).filter(|&y| is_reversed(y)).collect();
    assert_eq!(reversed, [4]);
    let lines = text(&drawn);
    for (y, sign, state) in [
        (4, "▶ ▲ 3000", "LISTEN 2"),
        (5, "▲ 8000", "LISTEN idle"),
        (7, "▲ 443", "LISTEN "),
        (11, "  52011", "ESTABLISHED"),
    ] {
        assert!(
            lines[y].contains(sign) && lines[y].contains(state),
            "{}",
            lines[y]
        );
    }
}

#[test]
fn lamps_and_colours_mark_activity_reach_state_and_selection() {
    let mut app = harbour();
    app.parts = [Show::Never; 3];
    let drawn = screen(&mut app, 124, 14);
    // Below the bar, the border, the titles and the header of the project.
    for (y, sign, port, reach, state) in [
        (4, "▲", p::OK, p::ON_ACCENT, p::ON_ACCENT),
        (5, "▲", p::CALM, p::TEXT_DIM, p::TEXT),
        (7, "▲", p::CALM, p::WARN, p::TEXT),
        (11, " ", p::TEXT, p::TEXT_DIM, p::TEXT),
    ] {
        let [first, second, third] = [3, 48, 72].map(|x| &drawn[(x, y)]);
        assert_eq!(
            (first.symbol(), first.fg, second.fg, third.fg),
            (sign, port, reach, state),
            "{y}"
        );
    }
    // The chosen row is amber, its lamp is not.
    let grounds = [(6, 4), (6, 5), (3, 4), (3, 5)].map(|at| drawn[at].bg);
    assert_eq!(grounds, [p::ACCENT, p::PANEL, p::OK_GLOW, p::PANEL]);
    app.move_cursor(1);
    assert_eq!(screen(&mut app, 124, 14)[(48, 4)].fg, p::BAD);
}
