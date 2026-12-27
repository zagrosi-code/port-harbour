//! Key handling.

mod actions;
mod stop;
mod table;

use std::time::Duration;

use crossterm::event::{KeyCode, KeyEvent, KeyModifiers};

use crate::app::{App, Part, Show};
use crate::ui;
pub use actions::is_offered;
pub use stop::{confirms, denies, look};
use table::action;
pub use table::{Action, LineAction, KEYS};

pub fn handle_key(app: &mut App, k: KeyEvent) {
    // Who goes on has read the notice, and it may cover what is needed now.
    app.toast = None;
    if is_ctrl_c(k) {
        app.confirm_kill = None;
        app.should_quit = true;
    } else if app.confirm_kill.is_some() {
        stop::answer(app, k);
    } else if app.show_help {
        read_help(app, action(k));
    } else if app.filter_mode {
        type_filter(app, k);
    } else if let Some(action) = action(k) {
        perform(app, action);
    }
}

/// The key that quits from every mode.
pub fn is_ctrl_c(k: KeyEvent) -> bool {
    // With the capitals locked, the letter comes as a capital.
    has_ctrl(k) && matches!(k.code, KeyCode::Char('c' | 'C'))
}

fn has_ctrl(k: KeyEvent) -> bool {
    // AltGr, which types a character, comes as Ctrl and Alt on Windows.
    k.modifiers.contains(KeyModifiers::CONTROL) && !k.modifiers.contains(KeyModifiers::ALT)
}

/// Takes text that was pasted. Only the filter has a use for it.
pub fn paste(app: &mut App, text: &str) {
    if app.filter_mode {
        app.filter.extend(text.chars().filter(|c| !c.is_control()));
        app.apply_filter_and_sort();
    }
}

fn perform(app: &mut App, action: Action) {
    match action {
        Action::Up => app.move_cursor(-1),
        Action::Down => app.move_cursor(1),
        Action::PageUp => app.move_cursor(-10),
        Action::PageDown => app.move_cursor(10),
        Action::First => app.move_to_first(),
        Action::Last => app.move_cursor(isize::MAX),
        Action::Line(action) => actions::act(app, action),
        Action::Filter => app.filter_mode = true,
        Action::Leave => {
            app.filter.clear();
            app.apply_filter_and_sort();
        }
        Action::NextOrder => {
            let next = app.sort_key.next();
            // Whatever was reversed before, the heaviest server comes first.
            app.order_by(next, app.sort_reverse && !next.is_by_load());
        }
        Action::Reverse => app.order_by(app.sort_key, !app.sort_reverse),
        Action::Scope => {
            app.listening_only = !app.listening_only;
            app.network_only = false;
            app.apply_filter_and_sort();
            app.rescan(Duration::ZERO);
        }
        Action::Network => {
            app.network_only = !app.network_only;
            app.apply_filter_and_sort();
        }
        Action::Scan => app.rescan(Duration::ZERO),
        Action::Pause => app.paused = !app.paused,
        Action::Faster => app.faster(),
        Action::Slower => app.slower(),
        Action::Toggle(part) => toggle(app, part),
        Action::Help => (app.show_help, app.help_offset) = (true, 0),
        Action::Quit => app.should_quit = true,
    }
}

/// Hides a part that is on the screen, and shows one that is not.
fn toggle(app: &mut App, part: Part) {
    if ui::is_drawn(app, part) {
        app.parts[part as usize] = Show::Never;
        return;
    }
    app.parts[part as usize] = Show::Always;
    if !ui::is_drawn(app, part) {
        let name = match part {
            Part::Details => "details",
            Part::Totals => "stats",
            Part::Banner => "banner",
        };
        app.set_toast(format!("This window is too small for the {name}"));
    }
}

fn read_help(app: &mut App, action: Option<Action>) {
    let offset = app.help_offset;
    app.help_offset = match action {
        Some(Action::Leave | Action::Quit | Action::Help) => {
            app.show_help = false;
            return;
        }
        Some(Action::Up) => offset.saturating_sub(1),
        Some(Action::Down) => offset + 1,
        Some(Action::PageUp) => offset.saturating_sub(10),
        Some(Action::PageDown) => offset + 10,
        _ => return,
    };
}

fn type_filter(app: &mut App, k: KeyEvent) {
    match k.code {
        KeyCode::Esc => {
            app.filter_mode = false;
            app.filter.clear();
        }
        KeyCode::Enter => {
            app.filter_mode = false;
            app.choose();
            return;
        }
        KeyCode::Backspace => _ = app.filter.pop(),
        KeyCode::Char(c) if !has_ctrl(k) => app.filter.push(c),
        _ => return,
    }
    app.apply_filter_and_sort();
}

#[cfg(test)]
mod tests;
