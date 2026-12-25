//! What `portharbour kill` stops, and what it leaves alone.

#[path = "support/commands.rs"]
mod commands;
mod support;

use std::net::UdpSocket;
use std::time::Duration;

use commands::{code, free_port, text, SECRET};
use serde_json::{json, Value};
use support::server::{turn, Program, Server, SERVE};
use support::{rows_on, scanner};

/// Without its answer, a script would take the process for a survivor.
#[test]
#[cfg(target_os = "linux")]
fn a_full_disk_does_not_hide_that_the_signal_was_sent() {
    let _turn = turn();
    let mut server = Server::start("memcached", 0, &[SERVE]);
    let output = std::process::Command::new(env!("CARGO_BIN_EXE_portharbour"))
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

/// A program can call itself what it likes, and somebody may look at JSON in a terminal.
#[test]
fn no_answer_has_a_character_that_a_terminal_obeys() {
    let _turn = turn();
    // The first one starts an order, as ESC [ does. The other turns the text after it around.
    const NAME: &str = "ca\u{9b}2J\u{202e}eh";
    let mut server = Server::start(NAME, 0, &[SERVE]);
    let harmless = |args: &[&str]| {
        let answer = scanner(args).stdout;
        let obeyed = |c: char| c != '\n' && (c.is_control() || c == '\u{202e}');
        assert!(!text(&answer).contains(obeyed), "{args:?}");
        answer
    };
    let port = server.port.to_string();
    // Whoever reads it as JSON gets the name all the same.
    let has_name = |process: &Value| process.as_str().unwrap().contains(NAME);
    for args in [
        &["--once"][..],
        &["list", "--json"],
        &["find", &port, "--json"],
    ] {
        let rows = rows_on(server.port, &harmless(args));
        assert!(has_name(&rows[0]["process"]), "{args:?}: {rows:?}");
    }
    for more in [&[][..], &["--yes"]] {
        let answer = harmless(&[&["kill", &port, "--json"], more].concat());
        let answer: Value = serde_json::from_slice(&answer).unwrap();
        assert!(has_name(&answer["owners"][0]["process"]), "{answer}");
    }
    assert!(ends(&mut server));
}
