//! Stopping the process on the selected row.

use std::sync::mpsc::channel;
use std::thread;
use std::time::Duration;

use anyhow::Result;
use crossterm::event::{KeyCode, KeyEvent, KeyModifiers};

use super::{action, Action, LineAction};
use crate::app::App;
use crate::conn::Conn;
use crate::scan::Scanner;
use crate::terminate::{
    keeper_notice, refusal, terminate, KillTarget, CONTAINER_NOTICE, TERMINATION_LABEL,
};

pub const UNKNOWN: &str = "The process on this row is not known. It may belong to another user";

const NOT_SEEN: &str = "Could not look at the ports again, so nothing was stopped";
const JUST_CAME: &str = "This row has only just come here. Look, then press k again";

/// How long a row that has come by itself stands under the cursor before `k` asks about it.
/// The key may have been meant for the row that was there before.
const SETTLE: Duration = Duration::from_secs(1);

/// A system that has not answered by then may never.
const LOOK: Duration = Duration::from_secs(5);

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

/// Why `k` has to wait: the row under the cursor has only just come there by itself, and the
/// key may have been meant for the one before.
pub fn too_soon(app: &App) -> Option<&'static str> {
    let has_just_come = app.came_at.is_some_and(|at| at.elapsed() < SETTLE);
    (has_just_come && app.selected_conn().is_some()).then_some(JUST_CAME)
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

/// Whether `k` says no to the question. Whatever else is typed does, as it may not even be meant
/// for this window. The key that asks does not, for it comes again while it is held.
pub fn denies(k: KeyEvent) -> bool {
    let is_typed = matches!(k.code, KeyCode::Char(_) | KeyCode::Enter | KeyCode::Esc);
    is_typed && !confirms(k) && action(k) != Some(Action::Line(LineAction::Stop))
}

/// Takes the answer to the question.
pub fn answer(app: &mut App, k: KeyEvent) {
    if !confirms(k) && !denies(k) {
        return;
    }
    let Some(target) = app.confirm_kill.take().filter(|_| confirms(k)) else {
        return;
    };
    if let Some(notice) = objection(app, &target) {
        return app.set_toast(notice);
    }
    app.set_toast(match terminate(&target) {
        Ok(()) => format!("{TERMINATION_LABEL} → {target}"),
        Err(error) => format!("kill failed: {error}"),
    });
    // By then most processes have ended.
    app.rescan(Duration::from_millis(250));
}

/// Why `target` is not stopped after all. The list can be minutes old, above all while it is
/// paused: since then the process may have opened a forward, or left the port of the question.
fn objection(app: &App, target: &KillTarget) -> Option<String> {
    if let Some(notice) = refusal(&app.conns, target.pid) {
        return Some(notice.into());
    }
    let Ok(now) = (app.look)() else {
        return Some(NOT_SEEN.into());
    };
    if let Some(notice) = refusal(&now, target.pid) {
        return Some(notice.into());
    }
    let holds = |c: &Conn| c.pid == Some(target.pid) && c.port == target.port;
    let gone = || {
        let (pid, port) = (target.pid, target.port);
        format!("PID {pid} has left port {port}, so nothing was stopped")
    };
    (!now.iter().any(holds)).then(gone)
}

/// Every socket as it is now.
pub fn look() -> Result<Vec<Conn>> {
    within(LOOK, || Scanner::new().scan(false))
}

/// What `work` finds, unless it takes longer than `limit`. It runs on a thread of its own: a
/// query that hangs must not take the view with it.
fn within<T: Send + 'static>(
    limit: Duration,
    work: impl FnOnce() -> Result<T> + Send + 'static,
) -> Result<T> {
    let (found, inbox) = channel();
    let run = move || {
        // After the limit, nobody listens any more.
        let _ = found.send(work());
    };
    thread::Builder::new().name("look".into()).spawn(run)?;
    inbox.recv_timeout(limit)?
}

#[cfg(test)]
pub mod tests {
    use std::time::Instant;

    use anyhow::bail;

    use super::*;
    use crate::app::SortKey;
    use crate::app::{Entry, Line};
    use crate::conn::sample::{listener, load};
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
        app.came_at = None;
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

    /// A view that has just scanned, with the row of `server` selected.
    fn looking_at(server: &Server) -> App {
        let mut app = App::new();
        app.show(Scan::take(&mut Scanner::new(), &mut Watch::default(), true));
        let mut rows = app.conns.iter();
        let row = rows.position(|c| c.pid == Some(server.pid()) && c.port == server.port);
        select_only(&mut app, row.expect("the server is listed"));
        app
    }

    /// Asks to stop the selected row and says yes. Returns what the view says then.
    fn stop_the_row(app: &mut App) -> String {
        for key in ['k', 'y'] {
            handle_key(app, KeyCode::Char(key).into());
        }
        app.toast.take().expect("a word about the stop").0
    }

    /// A server of a process that no system has, with its share of the processor.
    fn busy(port: u16, percent: u64) -> Conn {
        let mut c = listener(port, None, "", "");
        c.pid = Some(i32::MAX as u32 - u32::from(port));
        c.load = load(50, Some(percent), 1);
        c
    }

    /// Takes over a scan that has found `conns`.
    fn scanned(app: &mut App, conns: Vec<Conn>) {
        let starts = conns.iter().filter_map(|c| Some((c.pid?, 1))).collect();
        app.show(Ok(Scan {
            conns,
            starts,
            ..Scan::default()
        }));
    }

    fn press(app: &mut App, code: KeyCode) {
        handle_key(app, code.into());
    }

    /// In an order by load, another server can come to the first line just before `k`.
    #[test]
    fn a_row_that_has_just_come_is_not_offered_to_stop() {
        let mut app = App::new();
        app.order_by(SortKey::Cpu, false);
        scanned(&mut app, vec![busy(3000, 90), busy(4000, 10)]);
        scanned(&mut app, vec![busy(3000, 10), busy(4000, 90)]);
        assert_eq!(app.selected_conn().unwrap().port, 4000);
        press(&mut app, KeyCode::Char('k'));
        assert!(app.confirm_kill.is_none(), "{:?}", app.confirm_kill);
        assert_eq!(app.toast.take().unwrap().0, JUST_CAME);

        // The refused key has taken no row: the cursor still stays on the first line.
        scanned(&mut app, vec![busy(3000, 90), busy(4000, 10)]);
        assert_eq!(app.selected_conn().unwrap().port, 3000);
        scanned(&mut app, vec![busy(3000, 10), busy(4000, 90)]);

        // Once it has stood there, it may be meant.
        app.came_at = Some(Instant::now() - SETTLE);
        press(&mut app, KeyCode::Char('k'));
        assert_eq!(app.confirm_kill.take().unwrap().port, 4000);

        // There is nothing above the first line, so this goes to no other row.
        press(&mut app, KeyCode::Home);
        scanned(&mut app, vec![busy(3000, 90), busy(4000, 10)]);
        press(&mut app, KeyCode::Up);
        press(&mut app, KeyCode::Char('k'));
        assert!(app.confirm_kill.is_none());
        // A row that the user goes to is meant at once.
        press(&mut app, KeyCode::Down);
        press(&mut app, KeyCode::Char('k'));
        assert_eq!(app.confirm_kill.take().unwrap().port, 4000);

        // While it stays where it is, others may come and go.
        scanned(&mut app, vec![busy(3000, 10), busy(4000, 90)]);
        press(&mut app, KeyCode::Char('k'));
        assert_eq!(app.confirm_kill.take().unwrap().port, 4000);
    }

    #[test]
    fn a_row_that_takes_the_place_of_a_gone_one_is_not_offered_at_once() {
        let mut app = App::new();
        // The first rows of all take nobody's place.
        scanned(&mut app, vec![busy(3000, 0), busy(4000, 0)]);
        press(&mut app, KeyCode::Char('k'));
        assert_eq!(app.confirm_kill.take().unwrap().port, 3000);

        press(&mut app, KeyCode::Down);
        scanned(&mut app, vec![busy(3000, 0)]);
        press(&mut app, KeyCode::Char('k'));
        assert!(app.confirm_kill.is_none());
        assert_eq!(app.toast.take().unwrap().0, JUST_CAME);

        // So has one that comes where a filter left no row.
        app.filter = "4000".into();
        app.apply_filter_and_sort();
        assert!(app.lines.is_empty());
        app.came_at = None;
        scanned(&mut app, vec![busy(3000, 0), busy(4000, 0)]);
        press(&mut app, KeyCode::Char('k'));
        assert!(app.confirm_kill.is_none());
        assert_eq!(app.toast.unwrap().0, JUST_CAME);
    }

    /// The list can be old, above all while it is paused.
    #[test]
    fn a_forward_opened_since_the_list_was_read_is_left_alone() {
        let _turn = turn();
        // Every listener of a program with this name counts as a forward.
        let mut ssh = Server::start("ssh", 0, &[SERVE]);
        let mut app = looking_at(&ssh);
        app.conns.iter_mut().for_each(|c| c.forward = None);
        assert_eq!(stop_the_row(&mut app), FORWARD_NOTICE);
        assert!(ssh.is_running());
    }

    #[test]
    fn a_port_that_was_given_up_is_left_alone() {
        let _turn = turn();
        let mut server = Server::start("node", 0, &[SERVE]);
        let mut app = looking_at(&server);
        // The list is from a time when the process had another port.
        let row = app.selected_entry().unwrap().first;
        app.conns[row].port = 1;
        let notice = format!(
            "PID {} has left port 1, so nothing was stopped",
            server.pid()
        );
        assert_eq!(stop_the_row(&mut app), notice);
        assert!(server.is_running());
    }

    #[test]
    fn a_stop_is_refused_when_nobody_can_look_anew() {
        let _turn = turn();
        let mut server = Server::start("node", 0, &[SERVE]);
        let mut app = looking_at(&server);
        app.look = || bail!("no more files");
        assert_eq!(stop_the_row(&mut app), NOT_SEEN);
        assert!(server.is_running());
    }

    #[test]
    fn a_look_that_hangs_is_given_up() {
        let hangs = || -> Result<()> {
            loop {
                thread::park();
            }
        };
        assert!(within(Duration::from_millis(10), hangs).is_err());
        assert_eq!(within(LOOK, || Ok(7)).unwrap(), 7);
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
