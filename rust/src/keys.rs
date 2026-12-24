//! Key handling.

mod stop;

use std::time::Duration;

use anyhow::Result;
use crossterm::event::{KeyCode, KeyEvent, KeyModifiers};

use crate::app::App;
use stop::{handle_kill_key, prompt_kill};

pub fn handle_key(app: &mut App, k: KeyEvent) -> Result<()> {
    // AltGr, which types a character, comes as Ctrl and Alt on Windows.
    let ctrl =
        k.modifiers.contains(KeyModifiers::CONTROL) && !k.modifiers.contains(KeyModifiers::ALT);
    if ctrl && matches!(k.code, KeyCode::Char('c' | 'C')) {
        app.confirm_kill = None;
        app.should_quit = true;
        return Ok(());
    }
    if app.confirm_kill.is_some() {
        return handle_kill_key(app, k);
    }
    if app.show_help {
        if matches!(
            k.code,
            KeyCode::Esc | KeyCode::Char('q') | KeyCode::Char('?')
        ) {
            app.show_help = false;
        }
        return Ok(());
    }
    if app.filter_mode {
        return handle_filter_key(app, k, ctrl);
    }

    match (k.code, k.modifiers) {
        (KeyCode::Char('q'), _) => app.should_quit = true,
        (KeyCode::Char('?'), _) => app.show_help = true,
        (KeyCode::Char('r'), _) => app.rescan(Duration::ZERO),
        (KeyCode::Char('p'), _) => app.paused = !app.paused,
        (KeyCode::Char('a'), _) => {
            app.listening_only = !app.listening_only;
            app.rescan(Duration::ZERO);
        }
        (KeyCode::Char('g'), _) => app.show_stats = !app.show_stats,
        (KeyCode::Char('b'), _) => app.show_banner = !app.show_banner,
        (KeyCode::Char('s'), KeyModifiers::SHIFT) | (KeyCode::Char('S'), _) => {
            app.sort_reverse = !app.sort_reverse;
            app.apply_filter_and_sort();
        }
        (KeyCode::Char('s'), _) => {
            app.sort_key = app.sort_key.next();
            app.apply_filter_and_sort();
        }
        (KeyCode::Char('/'), _) => app.filter_mode = true,
        (KeyCode::Esc, _) if !app.filter.is_empty() => {
            app.filter.clear();
            app.apply_filter_and_sort();
        }
        (KeyCode::Char('k'), KeyModifiers::NONE) => prompt_kill(app),
        (KeyCode::Char('y'), _) => copy_pid(app),
        (KeyCode::Char('+'), _) | (KeyCode::Char('='), _) => app.faster(),
        (KeyCode::Char('-'), _) | (KeyCode::Char('_'), _) => app.slower(),
        (KeyCode::Down, _) | (KeyCode::Char('j'), _) => app.move_cursor(1),
        (KeyCode::Up, _) | (KeyCode::Char('K' | 'k'), KeyModifiers::SHIFT) => app.move_cursor(-1),
        (KeyCode::PageDown, _) => app.move_cursor(10),
        (KeyCode::PageUp, _) => app.move_cursor(-10),
        (KeyCode::Home, _) => app.move_cursor(isize::MIN),
        (KeyCode::End, _) => app.move_cursor(isize::MAX),
        (KeyCode::Char(' '), _) => app.toggle_fold(),
        _ => {}
    }
    Ok(())
}

fn handle_filter_key(app: &mut App, k: KeyEvent, ctrl: bool) -> Result<()> {
    match k.code {
        KeyCode::Esc => {
            app.filter_mode = false;
            app.filter.clear();
            app.apply_filter_and_sort();
        }
        KeyCode::Enter => {
            app.filter_mode = false;
            app.choose();
        }
        KeyCode::Backspace => {
            app.filter.pop();
            app.apply_filter_and_sort();
        }
        KeyCode::Char(c) if !ctrl => {
            app.filter.push(c);
            app.apply_filter_and_sort();
        }
        _ => {}
    }
    Ok(())
}

#[cfg(feature = "clipboard")]
fn copy_pid(app: &mut App) {
    let Some(pid) = app.selected_conn().and_then(|c| c.pid) else {
        app.set_toast("cannot verify the process on this row".into());
        return;
    };
    match arboard::Clipboard::new().and_then(|mut cb| cb.set_text(pid.to_string())) {
        Ok(_) => app.set_toast(format!("PID {pid} → clipboard")),
        Err(e) => app.set_toast(format!("clipboard error: {e}")),
    }
}

#[cfg(not(feature = "clipboard"))]
fn copy_pid(app: &mut App) {
    app.set_toast("clipboard feature disabled".into());
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scan::sample::listener;
    use crate::terminate::KillTarget;

    #[test]
    fn shifted_k_navigates_up_without_prompting() {
        let mut app = App::new();
        app.conns = [3000, 8000].map(|port| listener(port, None, "", "")).into();
        app.apply_filter_and_sort();
        app.move_cursor(1);
        assert_eq!(app.selected_conn().unwrap().port, 8000);
        handle_key(
            &mut app,
            KeyEvent::new(KeyCode::Char('K'), KeyModifiers::SHIFT),
        )
        .unwrap();
        assert_eq!(app.selected_conn().unwrap().port, 3000);
        assert!(app.confirm_kill.is_none() && app.toast.is_none());
    }

    fn press(app: &mut App, code: char, modifiers: KeyModifiers) {
        handle_key(app, KeyEvent::new(KeyCode::Char(code), modifiers)).unwrap();
    }

    #[test]
    fn ctrl_c_quits_from_every_mode_and_stops_nothing() {
        for mode in ["list", "filter", "help", "question"] {
            // With the capitals locked, the letter comes as a capital.
            for letter in ['c', 'C'] {
                let mut app = App::new();
                app.filter_mode = mode == "filter";
                app.show_help = mode == "help";
                app.confirm_kill = (mode == "question").then(|| KillTarget {
                    start_time: 1,
                    pid: std::process::id(),
                    name: "node".into(),
                    port: 9000,
                });
                press(&mut app, letter, KeyModifiers::CONTROL);
                assert!(app.should_quit, "{mode}");
                assert!(app.confirm_kill.is_none(), "{mode}");
                assert!(app.toast.is_none(), "{mode}");
            }
        }
    }

    #[test]
    fn a_filter_takes_text_and_no_control_keys() {
        let mut app = App::new();
        app.filter_mode = true;
        press(&mut app, 'a', KeyModifiers::NONE);
        press(&mut app, 'u', KeyModifiers::CONTROL);
        press(&mut app, 'B', KeyModifiers::SHIFT);
        // Windows reports the key for third characters as both.
        press(&mut app, '@', KeyModifiers::CONTROL | KeyModifiers::ALT);
        assert_eq!(app.filter, "aB@");
        assert!(!app.should_quit);
    }
}
