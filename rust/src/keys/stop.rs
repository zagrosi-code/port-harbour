//! Stopping the process on the selected row.

use std::time::Duration;

use crossterm::event::{KeyCode, KeyEvent, KeyModifiers};

use super::{action, Action, LineAction};
use crate::app::App;
use crate::conn::Conn;
use crate::terminate::{
    keeper_notice, refusal, terminate, KillTarget, CONTAINER_NOTICE, TERMINATION_LABEL,
};

pub const UNKNOWN: &str = "The process on this row is not known. It may belong to another user";

/// The process that serves `c`, or why it cannot be stopped.
pub fn target(app: &App, c: &Conn) -> Result<KillTarget, &'static str> {
    let pid = c.pid.ok_or(UNKNOWN)?;
    if let Some(notice) = keeper_notice(&app.conns, pid) {
        return Err(notice);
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

/// Whether `k` says yes to the question. Enter does not: a command that ends in a `k`, such
/// as `npm link`, would ask and confirm when it is typed into the wrong window. Nor does `y`
/// with Alt: Esc, and what is pressed soon after it, can come as one key.
pub fn confirms(k: KeyEvent) -> bool {
    let is_combined = k
        .modifiers
        .intersects(KeyModifiers::CONTROL | KeyModifiers::ALT);
    !is_combined && matches!(k.code, KeyCode::Char('y' | 'Y'))
}

/// Takes the answer to the question. Whatever else is typed is a no, as it may not even be
/// meant for this window.
pub fn answer(app: &mut App, k: KeyEvent) {
    let is_typed = matches!(k.code, KeyCode::Char(_) | KeyCode::Enter | KeyCode::Esc);
    // The key that asks comes again while it is held.
    let asks_again = action(k) == Some(Action::Line(LineAction::Stop));
    if !is_typed || asks_again {
        return;
    }
    let Some(target) = app.confirm_kill.take().filter(|_| confirms(k)) else {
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

#[cfg(test)]
pub mod tests {
    use super::*;
    use crate::app::{Entry, Line};
    use crate::conn::sample::listener;
    use crate::expected::Watch;
    use crate::forward::Forward;
    use crate::keys::handle_key;
    use crate::scan::Scanner;
    use crate::scans::Scan;
    use crate::server::{turn, Server, BUSY, SERVE};
    use crate::terminate::{FORWARD_NOTICE, TUNNEL_NOTICE};

    /// The start time is wrong, so that a test that fails stops nothing.
    pub fn question(pid: u32) -> KillTarget {
        KillTarget {
            start_time: 1,
            pid,
            name: "node".into(),
            port: 9000,
        }
    }

    #[test]
    fn whatever_else_is_typed_at_the_stop_question_is_a_no() {
        use KeyModifiers as Held;

        for (code, held, is_open) in [
            (KeyCode::Char('n'), Held::NONE, false),
            (KeyCode::Char('e'), Held::NONE, false),
            (KeyCode::Char('Y'), Held::CONTROL, false),
            // Esc and what is pressed soon after it can come as one key.
            (KeyCode::Char('y'), Held::ALT, false),
            (KeyCode::Enter, Held::NONE, false),
            (KeyCode::Esc, Held::NONE, false),
            // Some terminals send this for a turn of the wheel.
            (KeyCode::Up, Held::NONE, true),
            // This one asked, and comes again while it is held.
            (KeyCode::Char('k'), Held::NONE, true),
        ] {
            let mut app = App::new();
            app.confirm_kill = Some(question(std::process::id()));
            handle_key(&mut app, KeyEvent::new(code, held));
            let state = (app.confirm_kill.is_some(), app.toast);
            assert_eq!(state, (is_open, None), "{code:?} with {held:?}");
        }
    }

    /// Shows only this row of `app` and selects it. Another program's new row can
    /// have moved the selection.
    fn select_only(app: &mut App, first: usize) {
        app.lines = vec![Line::Entry(Entry { first, twin: None })];
        app.cursor = 0;
    }

    /// The first row of `app` belongs to `pid`, which only gets `notice`.
    fn assert_left_alone(mut app: App, pid: u32, notice: &str) {
        select_only(&mut app, 0);
        handle_key(&mut app, KeyCode::Char('k').into());
        assert!(app.confirm_kill.is_none());
        assert_eq!(app.toast.take().unwrap().0, notice);

        // An older question gets the same answer.
        app.confirm_kill = Some(question(pid));
        handle_key(&mut app, KeyCode::Char('y').into());
        assert_eq!(app.toast.unwrap().0, notice);
    }

    #[test]
    fn a_forward_and_a_tunnel_are_left_alone_on_every_row() {
        let pid = std::process::id();
        let mut connection = listener(9000, None, "", "");
        connection.pid = Some(pid);
        let mut forward = connection.clone();
        forward.forward = Some(Forward {
            kind: "ssh",
            target_port: None,
        });
        let mut tunnel = connection.clone();
        tunnel.tunnel = Some("ngrok");
        for (other, notice) in [(forward, FORWARD_NOTICE), (tunnel, TUNNEL_NOTICE)] {
            let mut app = App::new();
            app.conns = vec![connection.clone(), other];
            assert_left_alone(app, pid, notice);
        }
    }

    #[test]
    fn an_engine_that_publishes_nothing_is_left_alone() {
        let _turn = turn();
        // Only the last argument makes this one an engine's.
        let mut engine = Server::start("gvproxy", 0, &[SERVE, BUSY, "run/podman.sock"]);
        let pid = engine.pid();
        let mut app = App::new();
        app.show(Scan::take(
            &mut Scanner::new(),
            &mut Watch::default(),
            false,
        ));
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
        app.show(Scan::take(&mut scanner, &mut Watch::default(), true));
        writeln!(server.process.stdin.as_ref().unwrap()).unwrap();
        server.wait_for_port();
        app.show(Scan::take(&mut scanner, &mut Watch::default(), true));

        let mut rows = app.conns.iter();
        let row = rows.position(|c| c.pid == Some(server.pid()) && c.port == server.port);
        select_only(&mut app, row.unwrap());
        for key in ['k', 'y'] {
            handle_key(&mut app, KeyCode::Char(key).into());
        }
        let notice = app.toast.unwrap().0;
        assert!(notice.starts_with(TERMINATION_LABEL), "{notice}");
        let end = server.process.wait().unwrap();
        assert_eq!(end.signal(), Some(15), "{notice}");
    }
}
