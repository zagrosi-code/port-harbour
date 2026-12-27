//! What tells the states apart, with colors and without.

use super::*;

#[test]
fn bar_and_filter_box_follow_the_state() {
    let mut app = harbour();
    app.parts = [Show::Never; 3];
    (app.paused, app.listening_only, app.sort_reverse) = (true, false, true);
    (app.filter_mode, app.filter) = (true, "tea".into());
    let drawn = text(&screen(&mut app, 90, 14));
    assert_eq!(
        drawn[0],
        " ◼ PAUSED       scope=ALL  sort=project ▼  rows=7  scan   42ms  filter='tea'"
    );
    assert!(drawn[1].starts_with("╔  FILTER (Esc to clear, Enter to apply)  ═"));
    assert!(drawn[2].starts_with("║▶ tea▌ "));
    app.filter_mode = false;
    app.network_only = true;
    let drawn = text(&screen(&mut app, 90, 14));
    assert!(drawn[0].starts_with(" ◼ PAUSED       scope=NETWORK  sort=project ▼"));
    assert!(drawn[1].starts_with("╔  FILTER  ═"));
    assert!(drawn[2].starts_with("║▶ tea "));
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
        (4, "▶ ● 3000", "LISTEN 2"),
        (5, "● 8000", "LISTEN idle"),
        (7, "◆ 443", "LISTEN "),
        (11, "○ 52011", "ESTABLISHED"),
    ] {
        assert!(
            lines[y].contains(sign) && lines[y].contains(state),
            "{}",
            lines[y]
        );
    }
}

#[test]
fn colours_mark_the_port_range_state_and_selection() {
    let mut app = harbour();
    app.parts = [Show::Never; 3];
    let drawn = screen(&mut app, 124, 14);
    // Below the bar, the border, the titles and the header of the project.
    for (y, sign, port, reach, state) in [
        (4, "●", p::BG, p::BG, p::BG),
        (5, "●", p::NEON_YELLOW, p::TEXT_DIM, p::NEON_GREEN),
        (7, "◆", p::NEON_RED, p::NEON_YELLOW, p::NEON_GREEN),
        (11, "○", p::NEON_GREEN, p::TEXT_DIM, p::NEON_CYAN),
    ] {
        let [first, second, third] = [3, 48, 72].map(|x| &drawn[(x, y)]);
        assert_eq!(
            (first.symbol(), first.fg, second.fg, third.fg),
            (sign, port, reach, state),
            "{y}"
        );
    }
    assert_eq!((drawn[(3, 4)].bg, drawn[(3, 5)].bg), (p::FRAME, p::PANEL));
    app.move_cursor(1);
    assert_eq!(screen(&mut app, 124, 14)[(48, 4)].fg, p::NEON_RED);
}
