//! Key handling.

use anyhow::Result;
use crossterm::event::{KeyCode, KeyEvent, KeyModifiers};

use crate::app::App;
use crate::terminate::{refusal, terminate, KillTarget, TERMINATION_LABEL};

pub fn handle_key(app: &mut App, k: KeyEvent) -> Result<()> {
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
        return handle_filter_key(app, k);
    }

    match (k.code, k.modifiers) {
        (KeyCode::Char('q'), _) | (KeyCode::Char('c'), KeyModifiers::CONTROL) => {
            app.should_quit = true;
        }
        (KeyCode::Char('?'), _) => app.show_help = true,
        (KeyCode::Char('r'), _) => app.tick(),
        (KeyCode::Char('p'), _) => app.paused = !app.paused,
        (KeyCode::Char('a'), _) => {
            app.listening_only = !app.listening_only;
            app.tick();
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
        (KeyCode::Down, _) | (KeyCode::Char('j'), _) => app.cursor_down(),
        (KeyCode::Up, _) | (KeyCode::Char('K' | 'k'), KeyModifiers::SHIFT) => app.cursor_up(),
        (KeyCode::PageDown, _) => app.cursor_page(1, 10),
        (KeyCode::PageUp, _) => app.cursor_page(-1, 10),
        (KeyCode::Home, _) => app.cursor_home(),
        (KeyCode::End, _) => app.cursor_end(),
        _ => {}
    }
    Ok(())
}

fn handle_filter_key(app: &mut App, k: KeyEvent) -> Result<()> {
    match k.code {
        KeyCode::Esc => {
            app.filter_mode = false;
            app.filter.clear();
            app.apply_filter_and_sort();
        }
        KeyCode::Enter => {
            app.filter_mode = false;
        }
        KeyCode::Backspace => {
            app.filter.pop();
            app.apply_filter_and_sort();
        }
        KeyCode::Char(c) => {
            app.filter.push(c);
            app.apply_filter_and_sort();
        }
        _ => {}
    }
    Ok(())
}

fn handle_kill_key(app: &mut App, k: KeyEvent) -> Result<()> {
    match k.code {
        KeyCode::Char('y') | KeyCode::Char('Y') | KeyCode::Enter => {
            if let Some(target) = app.confirm_kill.take() {
                if let Some(notice) = refusal(&app.conns, target.pid) {
                    app.set_toast(notice.into());
                    return Ok(());
                }
                let message = match terminate(&target) {
                    Ok(()) => format!("{TERMINATION_LABEL} → {target}"),
                    Err(error) => format!("kill failed: {error}"),
                };
                app.set_toast(message);
                app.tick();
            }
        }
        KeyCode::Esc | KeyCode::Char('n') | KeyCode::Char('N') | KeyCode::Char('q') => {
            app.confirm_kill = None;
        }
        _ => {}
    }
    Ok(())
}

fn prompt_kill(app: &mut App) {
    let pid = app.selected_conn().and_then(|c| c.pid);
    if let Some(notice) = pid.and_then(|pid| refusal(&app.conns, pid)) {
        app.set_toast(notice.into());
        return;
    }
    let target = app.selected_conn().and_then(|c| {
        let pid = c.pid?;
        Some(KillTarget {
            pid,
            start_time: app.scanner.observed_process_start(pid, &c.process)?,
            name: c.process.clone(),
            port: c.port,
        })
    });
    match target {
        Some(t) => app.confirm_kill = Some(t),
        None => app.set_toast("cannot verify the process on this row".into()),
    }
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
    use crate::forward::undeclared;
    use crate::scan::sample::listener;
    use crate::server::{turn, Server, BUSY, SERVE};
    use crate::terminate::{CONTAINER_NOTICE, FORWARD_NOTICE};

    #[test]
    fn shifted_k_navigates_up_without_prompting() {
        let mut app = App::new();
        app.filtered = vec![0, 1];
        app.table_state.select(Some(1));
        handle_key(
            &mut app,
            KeyEvent::new(KeyCode::Char('K'), KeyModifiers::SHIFT),
        )
        .unwrap();
        assert_eq!(app.table_state.selected(), Some(0));
        assert!(app.confirm_kill.is_none() && app.toast.is_none());
    }

    /// Shows only this row of `app` and selects it. Another program's new row can
    /// have moved the selection.
    fn select_only(app: &mut App, row: usize) {
        app.filtered = vec![row];
        app.table_state.select(Some(0));
    }

    /// The first row of `app` belongs to `pid`, which only gets `notice`.
    fn assert_left_alone(mut app: App, pid: u32, notice: &str) {
        select_only(&mut app, 0);
        handle_key(&mut app, KeyCode::Char('k').into()).unwrap();
        assert!(app.confirm_kill.is_none());
        assert_eq!(app.toast.take().unwrap().0, notice);

        // An older question gets the same answer.
        app.confirm_kill = Some(KillTarget {
            start_time: 1,
            pid,
            name: "node".into(),
            port: 9000,
        });
        handle_key(&mut app, KeyCode::Char('y').into()).unwrap();
        assert_eq!(app.toast.unwrap().0, notice);
    }

    #[test]
    fn a_forward_is_left_alone_on_every_row() {
        let pid = std::process::id();
        let mut connection = listener(9000, None, "", "");
        connection.pid = Some(pid);
        let mut forward = connection.clone();
        forward.forward = undeclared("ssh", &[]);
        let mut app = App::new();
        app.conns = vec![connection, forward];
        assert_left_alone(app, pid, FORWARD_NOTICE);
    }

    #[test]
    fn an_engine_that_publishes_nothing_is_left_alone() {
        let _turn = turn();
        // Only the last argument makes this one an engine's.
        let mut engine = Server::start("gvproxy", 0, &[SERVE, BUSY, "run/podman.sock"]);
        let pid = engine.pid();
        let mut app = App::new();
        app.listening_only = false;
        app.tick();
        app.conns
            .retain(|c| c.pid == Some(pid) && c.state != "LISTEN");
        assert_left_alone(app, pid, CONTAINER_NOTICE);
        assert!(engine.is_running());
    }

    /// The process keeps its number and its start time, not its name.
    #[test]
    #[cfg(unix)]
    fn a_server_behind_a_start_script_can_be_stopped() {
        use std::io::Write;
        use std::os::unix::process::ExitStatusExt;
        use std::process::Command;

        use crate::server::Program;

        let _turn = turn();
        let program = Program::named("memcached");
        let mut script = Command::new("sh");
        script
            .args(["-c", r#"read go; exec "$0" "$1""#])
            .args([program.path.as_os_str(), SERVE.as_ref()]);
        let mut server = Server::launch(program, script, 0);
        let mut app = App::new();
        app.tick();
        writeln!(server.process.stdin.as_ref().unwrap()).unwrap();
        server.wait_for_port();
        app.tick();

        let mut rows = app.conns.iter();
        let row = rows.position(|c| c.pid == Some(server.pid()) && c.port == server.port);
        select_only(&mut app, row.unwrap());
        for key in ['k', 'y'] {
            handle_key(&mut app, KeyCode::Char(key).into()).unwrap();
        }
        let notice = app.toast.unwrap().0;
        assert!(notice.starts_with(TERMINATION_LABEL), "{notice}");
        let end = server.process.wait().unwrap();
        assert_eq!(end.signal(), Some(15), "{notice}");
    }
}
