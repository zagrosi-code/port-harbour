//! Which key does what. Help and the bar at the bottom read it here too.

use crossterm::event::{KeyCode, KeyEvent, KeyModifiers};

use crate::app::Part;

/// What a key does while the list is shown.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Action {
    Up,
    Down,
    PageUp,
    PageDown,
    First,
    Last,
    Line(LineAction),
    Filter,
    Leave,
    NextOrder,
    Reverse,
    Scope,
    Network,
    Scan,
    Pause,
    Faster,
    Slower,
    Toggle(Part),
    Help,
    Quit,
}

/// What a key does with the selected line.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum LineAction {
    Fold,
    OpenPage,
    CopyAddress,
    OpenFolder,
    Stop,
    CopyPid,
}

/// Actions with their keys and what they do. A word for the bar at the bottom follows
/// if they can be there.
pub type Key = (&'static [Action], &'static str, &'static str, &'static str);

/// All keys, under the titles that help gives them.
pub const KEYS: [(&str, &[Key]); 4] = {
    use Action::*;
    use LineAction::*;
    use Part::*;
    let stop = if cfg!(windows) {
        "force terminate PID"
    } else {
        "kill PID (SIGTERM)"
    };
    [
        (
            "Navigation",
            &[
                (&[Up], "↑/K", "row up", ""),
                (&[Down], "↓/j", "row down", ""),
                (&[PageUp, PageDown], "PgUp/PgDn", "ten rows", ""),
                (&[First, Last], "Home/End", "first/last", ""),
                (&[Line(Fold)], "Space", "fold/unfold project", "fold"),
            ],
        ),
        (
            "Selected row",
            &[
                (&[Line(OpenPage)], "o", "open page in browser", "open"),
                (&[Line(CopyAddress)], "c", "copy address", "copy"),
                (&[Line(OpenFolder)], "f", "open project folder", "folder"),
                (&[Line(Stop)], "k", stop, "kill"),
                (&[Line(CopyPid)], "y", "copy PID", "PID"),
            ],
        ),
        (
            "List",
            &[
                (&[Filter], "/", "filter mode", "filter"),
                (&[Leave], "Esc", "exit filter / close box", "clear"),
                (&[NextOrder], "s", "cycle sort key", "sort"),
                (&[Reverse], "S", "reverse sort", ""),
                (&[Scope], "a", "toggle LISTEN/ALL scope", "scope"),
                (&[Network], "e", "toggle NETWORK scope", "network"),
                (&[Scan], "r", "refresh now", "refresh"),
                (&[Pause], "p", "pause / resume", "pause"),
                (&[Faster, Slower], "+/-", "faster / slower refresh", ""),
            ],
        ),
        (
            "View",
            &[
                (&[Toggle(Details)], "d", "toggle details", "details"),
                (&[Toggle(Totals)], "g", "toggle stats panel", ""),
                (&[Toggle(Banner)], "b", "toggle banner", ""),
                (&[Help], "?", "this help", "help"),
                (&[Quit], "q", "quit, as does Ctrl+C", "quit"),
            ],
        ),
    ]
};

/// What `k` does while the list is shown.
pub fn action(k: KeyEvent) -> Option<Action> {
    use Action::*;
    use LineAction::*;

    const NONE: KeyModifiers = KeyModifiers::NONE;
    const SHIFT: KeyModifiers = KeyModifiers::SHIFT;
    Some(match (k.code, k.modifiers) {
        (KeyCode::Up, _) | (KeyCode::Char('K' | 'k'), SHIFT) => Up,
        (KeyCode::Down, _) | (KeyCode::Char('j'), _) => Down,
        (KeyCode::PageUp, _) => PageUp,
        (KeyCode::PageDown, _) => PageDown,
        (KeyCode::Home, _) => First,
        (KeyCode::End, _) => Last,
        (KeyCode::Char(' '), _) => Line(Fold),
        (KeyCode::Char('o'), NONE) => Line(OpenPage),
        (KeyCode::Char('c'), NONE) => Line(CopyAddress),
        (KeyCode::Char('f'), NONE) => Line(OpenFolder),
        (KeyCode::Char('k'), NONE) => Line(Stop),
        (KeyCode::Char('y'), _) => Line(CopyPid),
        (KeyCode::Char('/'), _) => Filter,
        (KeyCode::Esc, _) => Leave,
        (KeyCode::Char('s'), SHIFT) | (KeyCode::Char('S'), _) => Reverse,
        (KeyCode::Char('s'), _) => NextOrder,
        (KeyCode::Char('a'), _) => Scope,
        // Not `n`: that is the answer to the stop question, and comes again while it is held.
        (KeyCode::Char('e'), _) => Network,
        (KeyCode::Char('r'), _) => Scan,
        (KeyCode::Char('p'), _) => Pause,
        (KeyCode::Char('+' | '='), _) => Faster,
        (KeyCode::Char('-' | '_'), _) => Slower,
        (KeyCode::Char('d'), NONE) => Toggle(Part::Details),
        (KeyCode::Char('g'), _) => Toggle(Part::Totals),
        (KeyCode::Char('b'), _) => Toggle(Part::Banner),
        (KeyCode::Char('?'), _) => Help,
        (KeyCode::Char('q'), _) => Quit,
        _ => return None,
    })
}
