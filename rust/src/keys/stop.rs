//! Stopping the process on the selected row.

use std::time::Duration;

use crossterm::event::{KeyCode, KeyEvent};

use crate::app::App;
use crate::scan::Conn;
use crate::terminate::{
    owns_forward, refusal, terminate, KillTarget, CONTAINER_NOTICE, FORWARD_NOTICE,
    TERMINATION_LABEL,
};

pub const UNKNOWN: &str = "The process on this row is not known. It may belong to another user";

/// The process that serves `c`, or why it cannot be stopped.
pub fn target(app: &App, c: &Conn) -> Result<KillTarget, &'static str> {
    let pid = c.pid.ok_or(UNKNOWN)?;
    if owns_forward(&app.conns, pid) {
        return Err(FORWARD_NOTICE);
    }
    let mut rows = app.conns.iter().filter(|c| c.pid == Some(pid));
    if rows.any(|c| c.container_engine.is_some()) {
        return Err(CONTAINER_NOTICE);
    }
    Ok(KillTarget {
        pid,
        start_time: *app.starts.get(&pid).ok_or(UNKNOWN)?,
        name: c.process.clone(),
        port: c.port,
    })
}

/// Asks whether to stop `target`.
pub fn ask(app: &mut App, target: KillTarget) {
    // The list does not show what the process has become since the last scan.
    match refusal(&app.conns, target.pid) {
        Some(notice) => app.set_toast(notice.into()),
        None => app.confirm_kill = Some(target),
    }
}

/// Takes the answer to the question.
pub fn answer(app: &mut App, k: KeyEvent) {
    match k.code {
        KeyCode::Char('y' | 'Y') | KeyCode::Enter => {
            let Some(target) = app.confirm_kill.take() else {
                return;
            };
            if let Some(notice) = refusal(&app.conns, target.pid) {
                return app.set_toast(notice.into());
            }
            app.set_toast(match terminate(&target) {
                Ok(()) => format!("{TERMINATION_LABEL} → {target}"),
                Err(error) => format!("kill failed: {error}"),
            });
            // By then most processes have ended.
            app.rescan(Duration::from_millis(250));
        }
        KeyCode::Esc | KeyCode::Char('n' | 'N' | 'q') => app.confirm_kill = None,
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::app::{Entry, Line};
    use crate::forward::undeclared;
    use crate::keys::handle_key;
    use crate::scan::{sample::listener, Scanner};
    use crate::scans::Scan;
    use crate::server::{turn, Server, BUSY, SERVE};
    use crate::terminate::{CONTAINER_NOTICE, FORWARD_NOTICE};

    /// Shows only this row of `app` and selects it. Another program's new row can
    /// have moved the selection.
    fn select_only(app: &mut App, first: usize) {
        app.lines = vec![Line::Entry(Entry { first, twin: None })];
        app.cursor = 0;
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
        app.show(Scan::take(&mut Scanner::new(), false));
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
        let mut scanner = Scanner::new();
        app.show(Scan::take(&mut scanner, true));
        writeln!(server.process.stdin.as_ref().unwrap()).unwrap();
        server.wait_for_port();
        app.show(Scan::take(&mut scanner, true));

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
