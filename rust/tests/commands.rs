//! The commands for scripts: what they print, how they end and what they refuse.

mod support;

use std::net::{TcpListener, UdpSocket};
use std::process::{Child, Command, Output, Stdio};
use std::time::Duration;

use serde_json::{json, Value};
use support::server::{turn, Program, Server, SERVE};
use support::{rows_on, scanner};

const SECRET: &str = "token-3f9a71c2";

fn text(bytes: &[u8]) -> String {
    String::from_utf8(bytes.to_vec()).unwrap()
}

fn code(output: &Output) -> Option<i32> {
    output.status.code()
}

fn start(args: &[&str]) -> Child {
    Command::new(env!("CARGO_BIN_EXE_portharbour"))
        .args(args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap()
}

fn free_port() -> u16 {
    let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
    listener.local_addr().unwrap().port()
}

#[test]
fn help_names_the_commands_and_their_exit_codes() {
    let _turn = turn();
    let help = text(&scanner(&["--help"]).stdout);
    for command in ["list", "find", "wait", "kill"] {
        assert!(help.contains(&format!("\n  {command} ")), "{help}");
        let output = scanner(&[command, "--help"]);
        assert_eq!(code(&output), Some(0));
        let help = text(&output.stdout);
        for part in ["Exit codes", "0  done", "1  nothing found", "2  refused"] {
            assert!(help.contains(part), "{part} in {help}");
        }
    }
}

#[test]
fn wrong_usage_ends_with_2_and_prints_nothing() {
    let _turn = turn();
    for args in [
        vec!["list", "--once"],
        vec!["--once", "list"],
        vec!["--interval", "500", "kill", "80"],
        vec!["find"],
        vec!["find", " "],
        vec!["find", "0"],
        vec!["find", "70000"],
        vec!["wait", "0"],
        vec!["wait", "http"],
        vec!["wait", "80", "--timeout", "-1"],
        vec!["wait", "80", "--timeout", "NaN"],
        vec!["kill"],
        vec!["kill", "70000"],
        vec!["kill", "80", "443"],
    ] {
        let output = scanner(&args);
        assert_eq!(code(&output), Some(2), "{args:?}");
        assert!(output.stdout.is_empty(), "{args:?}");
        assert!(!output.stderr.is_empty(), "{args:?}");
    }
}

#[test]
fn list_and_find_print_listeners_without_their_arguments() {
    let _turn = turn();
    let server = Server::start("memcached", 0, &[SERVE, "--skip", SECRET]);
    let port = server.port.to_string();
    let prefix = &port[..port.len() - 1];

    let list = scanner(&["list", "--json"]);
    assert_eq!(code(&list), Some(0));
    let frame: Value = serde_json::from_slice(&list.stdout).unwrap();
    assert!(frame["ts"].is_u64() && frame["scan_ms"].is_u64());
    assert_eq!(frame["listening_only"], true);
    let ports: Vec<_> = frame["conns"]
        .as_array()
        .unwrap()
        .iter()
        .map(|row| row["port"].as_u64().unwrap())
        .collect();
    assert!(ports.is_sorted() && ports[0] > 0, "{ports:?}");
    assert_eq!(
        rows_on(server.port, &list.stdout)[0]["framework"],
        "Memcached"
    );

    for query in [port.as_str(), "MEMcached"] {
        let found = scanner(&["find", query, "--json"]);
        assert_eq!(code(&found), Some(0), "{query}");
        let rows = rows_on(server.port, &found.stdout);
        assert_eq!(rows.len(), 1, "{query}: {rows:?}");
        assert_eq!(rows[0]["pid"], server.pid());

        let table = scanner(&["find", query]);
        assert_eq!(code(&table), Some(0), "{query}");
        let table = text(&table.stdout);
        assert!(table.starts_with("PORT "), "{table}");
        let row = table.lines().find(|line| line.starts_with(&port)).unwrap();
        let pid = server.pid().to_string();
        for part in ["TCP", &pid, "memcached", "Memcached", "127.0.0.1"] {
            assert!(row.contains(part), "{part} in {row}");
        }
        assert!(!table.contains(SECRET));
    }
    // A number is a whole port, and an argument is not for anyone to find.
    for query in [prefix, SECRET] {
        let output = scanner(&["find", query, "--json"]);
        assert!(rows_on(server.port, &output.stdout).is_empty(), "{query}");
    }
    let nothing = scanner(&["find", SECRET]);
    assert_eq!(code(&nothing), Some(1));
    assert!(nothing.stdout.is_empty() && !nothing.stderr.is_empty());
    assert!(!text(&list.stdout).contains(SECRET));
}

#[test]
fn wait_answers_at_once_or_when_the_port_changes() {
    let _turn = turn();
    let port = free_port();
    let name = port.to_string();
    let opening = start(&["wait", &name, "--timeout", "30", "--json"]);
    std::thread::sleep(Duration::from_millis(700));
    // A datagram socket on the port does not open it.
    let datagrams = UdpSocket::bind(("127.0.0.1", port)).unwrap();
    let closed = scanner(&["wait", &name, "--timeout", "0.3", "--json"]);
    assert_eq!(code(&closed), Some(1));
    let answer: Value = serde_json::from_slice(&closed.stdout).unwrap();
    assert_eq!(
        (&answer["port"], &answer["open"], &answer["timed_out"]),
        (&json!(port), &json!(false), &json!(true))
    );
    assert!(answer["waited_ms"].as_u64() >= Some(300), "{answer}");
    drop(datagrams);

    let listener = TcpListener::bind(("127.0.0.1", port)).unwrap();
    let opened = opening.wait_with_output().unwrap();
    assert_eq!(code(&opened), Some(0));
    let answer: Value = serde_json::from_slice(&opened.stdout).unwrap();
    assert_eq!(
        (&answer["open"], &answer["timed_out"]),
        (&json!(true), &json!(false))
    );
    assert!(answer["waited_ms"].as_u64() >= Some(500), "{answer}");

    let busy = scanner(&["wait", &name, "--free", "--timeout", "0"]);
    assert_eq!(code(&busy), Some(1));
    assert!(busy.stdout.is_empty() && !busy.stderr.is_empty());
    let freeing = start(&["wait", &name, "--free"]);
    std::thread::sleep(Duration::from_millis(300));
    drop(listener);
    let freed = freeing.wait_with_output().unwrap();
    assert_eq!(code(&freed), Some(0));
    assert!(text(&freed.stdout).contains(&name));
}

#[test]
fn a_reader_that_leaves_does_not_change_the_exit_code() {
    let _turn = turn();
    let port = free_port().to_string();
    let command = ["wait", &port, "--timeout", "0.5", "--json"];
    for args in [&command[..], &command[..4]] {
        let mut waiting = start(args);
        drop((waiting.stdout.take(), waiting.stderr.take()));
        assert_eq!(waiting.wait().unwrap().code(), Some(1), "{args:?}");
    }
}

/// Without its answer, a script would take the process for a survivor.
#[test]
#[cfg(target_os = "linux")]
fn a_full_disk_does_not_hide_that_the_signal_was_sent() {
    let _turn = turn();
    let mut server = Server::start("memcached", 0, &[SERVE]);
    let output = Command::new(env!("CARGO_BIN_EXE_portharbour"))
        .args(["kill", &server.port.to_string(), "--yes", "--json"])
        .stdout(std::fs::File::create("/dev/full").unwrap())
        .output()
        .unwrap();
    assert_eq!(code(&output), Some(2));
    let sent = format!("SIGTERM → memcached (PID {})", server.pid());
    assert!(text(&output.stderr).contains(&sent));
    assert!(ends(&mut server));
}

/// Waits up to five seconds for the server's end.
fn ends(server: &mut Server) -> bool {
    (0..100).any(|_| {
        std::thread::sleep(Duration::from_millis(50));
        !server.is_running()
    })
}

fn killed(port: u16, args: &[&str]) -> (Option<i32>, Value) {
    let port = port.to_string();
    let output = scanner(&[&["kill", &port, "--json"], args].concat());
    assert!(output.stderr.is_empty(), "{}", text(&output.stderr));
    (
        code(&output),
        serde_json::from_slice(&output.stdout).unwrap(),
    )
}

#[test]
fn kill_stops_a_single_owner_once_it_may() {
    let _turn = turn();
    let mut server = Server::start("memcached", 0, &[SERVE, "--skip", SECRET]);
    let port = server.port;
    let process = &rows_on(port, &scanner(&["--once"]).stdout)[0]["process"];
    let owners = json!([{"pid": server.pid(), "process": process}]);

    // Nobody can answer the question here, so the flag has to.
    let unasked = scanner(&["kill", &port.to_string()]);
    assert_eq!(code(&unasked), Some(2));
    assert!(unasked.stdout.is_empty());
    assert!(text(&unasked.stderr).contains("--yes"));
    let (code, answer) = killed(port, &[]);
    assert_eq!((code, &answer["signalled"]), (Some(2), &json!(false)));
    assert_eq!(answer["reason"], "not_confirmed");
    assert_eq!(answer["owners"], owners);
    assert!(server.is_running());

    let (code, answer) = killed(port, &["--yes"]);
    assert_eq!(code, Some(0), "{answer}");
    assert_eq!(
        answer,
        json!({"port": port, "signalled": true, "owners": owners})
    );
    assert!(ends(&mut server));

    // Without a yes, in case someone else has the port by now.
    let (code, answer) = killed(port, &[]);
    assert_eq!(
        (code, &answer["reason"]),
        (Some(1), &json!("nothing_found"))
    );
    assert_eq!(answer["owners"], json!([]));
}

#[test]
fn kill_refuses_a_port_with_several_owners_and_lists_them() {
    let _turn = turn();
    // A worker shares the server's socket where the system allows it, and this test
    // holds the same port for datagrams.
    let worker = std::env::current_exe().unwrap();
    let args = [SERVE, worker.to_str().unwrap(), "--skip", SECRET];
    let mut server = Server::start("memcached", 0, &args);
    let _datagrams = UdpSocket::bind(("127.0.0.1", server.port)).unwrap();
    let pids = [server.pid(), std::process::id()];

    let (code, answer) = killed(server.port, &["--yes"]);
    assert_eq!((code, &answer["signalled"]), (Some(2), &json!(false)));
    assert_eq!(answer["reason"], "several_owners");
    let listed: Vec<_> = answer["owners"]
        .as_array()
        .unwrap()
        .iter()
        .map(|owner| owner["pid"].as_u64().unwrap() as u32)
        .collect();
    assert_eq!(listed.len(), if cfg!(unix) { 3 } else { 2 }, "{answer}");
    assert!(listed.is_sorted() && pids.iter().all(|pid| listed.contains(pid)));

    let refused = scanner(&["kill", &server.port.to_string(), "--yes"]);
    let message = text(&refused.stderr);
    for pid in listed {
        assert!(message.contains(&format!("PID {pid} ")), "{message}");
    }
    assert!(!message.contains(SECRET));
    assert!(server.is_running());
}

#[test]
fn kill_leaves_a_port_forward_to_its_own_tool() {
    let _turn = turn();
    let port = free_port();
    let forward = format!("{port}:80");
    let server = Server::start("kubectl", port, &["port-forward", SERVE, &forward]);
    let declared = json!({"kind": "kubectl", "target_port": 80});
    // SSH also reads forwards from its configuration, and kubectl can leave the
    // choice of a port to the system.
    let ssh = Server::start("ssh", 0, &[SERVE]);
    let kubectl = Server::start("kubectl.1.29", 0, &["port-forward", SERVE, ":80"]);
    let list = scanner(&["list", "--json"]).stdout;
    for (mut server, forward) in [
        (server, declared),
        (ssh, json!({"kind": "ssh"})),
        (kubectl, json!({"kind": "kubectl"})),
    ] {
        assert_eq!(rows_on(server.port, &list)[0]["forward"], forward);
        let (code, answer) = killed(server.port, &["--yes"]);
        assert_eq!((code, &answer["signalled"]), (Some(2), &json!(false)));
        assert_eq!(answer["reason"], "forward");
        assert!(server.is_running());
    }
    let mut proxy = Server::start("kubectl", 0, &["proxy", SERVE]);
    let row = &rows_on(proxy.port, &scanner(&["--once"]).stdout)[0];
    assert!(row.get("forward").is_none(), "{row}");
    assert_eq!(killed(proxy.port, &["--yes"]).0, Some(0));
    assert!(ends(&mut proxy));
}

#[test]
fn kill_leaves_containers_to_their_engine() {
    let _turn = turn();
    // Docker can have two processes on a port, and both are its own.
    let second = Program::named("docker-proxy");
    let args = [SERVE, second.path.to_str().unwrap()];
    let mut engine = Server::start("docker-proxy", 0, &args);
    let owners = |answer: &Value| answer["owners"].as_array().unwrap().len();
    let own = if cfg!(unix) { 2 } else { 1 };

    let (code, answer) = killed(engine.port, &["--yes"]);
    assert_eq!((code, &answer["signalled"]), (Some(2), &json!(false)));
    assert_eq!(answer["reason"], "container_engine");
    assert_eq!(owners(&answer), own, "{answer}");
    let message = answer["message"].as_str().unwrap();
    assert!(message.contains("Stop the container instead"), "{message}");
    let refused = scanner(&["kill", &engine.port.to_string(), "--yes"]);
    assert_eq!(refused.status.code(), Some(2));
    assert!(text(&refused.stderr).contains(message));

    // With someone else on the port, everyone is named.
    let _datagrams = UdpSocket::bind(("127.0.0.1", engine.port)).unwrap();
    let (code, answer) = killed(engine.port, &["--yes"]);
    assert_eq!((code, &answer["signalled"]), (Some(2), &json!(false)));
    assert_eq!(answer["reason"], "several_owners");
    assert_eq!(owners(&answer), own + 1, "{answer}");
    assert!(engine.is_running());
}
