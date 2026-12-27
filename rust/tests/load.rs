//! What a server takes together with the processes that it started. The servers are this program
//! again, each with a part to play.

#[path = "support/stream.rs"]
mod stream;
mod support;

use std::io::{stdin, stdout, BufRead, Write};
use std::net::TcpListener;
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};
use std::{env, thread};

use serde_json::Value;
use stream::Stream;
use support::server::{turn, Program, Server, BUSY, SERVE};
use support::{rows_on, scanner};

/// The variable with the words for what a process does. A `/` starts those for its child.
const PART: &str = "PORTHARBOUR_TEST_LOAD";
/// What the word `memory` holds.
const BYTES: u64 = 200_000_000;

static WORKS: AtomicBool = AtomicBool::new(true);

/// Does nothing in an ordinary test run. It ends with its input.
#[test]
fn play_a_part() {
    let Ok(part) = env::var(PART) else { return };
    let (own, below) = part.split_once('/').unwrap_or((&part, ""));
    let child = (!below.is_empty()).then(|| {
        let mut child = part_of(&env::current_exe().unwrap(), below);
        child.stdin(Stdio::piped()).stdout(Stdio::null());
        child.spawn().unwrap()
    });
    let mut listeners = Vec::new();
    let mut memory = Vec::new();
    for word in own.split_whitespace() {
        match word {
            "port" => listeners.push(TcpListener::bind(("127.0.0.1", 0)).unwrap()),
            // Numbers that differ, since a system can keep equal pages as one.
            "memory" => memory.extend(0..BYTES / 8),
            "work" => drop(thread::spawn(|| {
                while WORKS.load(Ordering::Relaxed) {
                    std::hint::spin_loop();
                }
            })),
            other => panic!("nobody plays {other}"),
        }
    }
    for listener in &listeners {
        let port = listener.local_addr().unwrap().port();
        writeln!(stdout(), "\nserving {port}").unwrap();
    }

    // One line lets all of them rest, and the next one ends those below.
    let mut lines = stdin().lock().lines();
    if lines.next().is_some() {
        WORKS.store(false, Ordering::Relaxed);
        if let Some(child) = &child {
            writeln!(child.stdin.as_ref().unwrap()).unwrap();
        }
    }
    lines.next();
    if let Some(mut child) = child {
        // Waiting closes its input.
        child.wait().unwrap();
    }
    lines.next();
}

fn part_of(program: &Path, part: &str) -> Command {
    let mut command = Command::new(program);
    command.arg("play_a_part").env(PART, part);
    command
}

fn server(part: &str) -> Server {
    let program = Program::named("node");
    let command = part_of(&program.path, part);
    let mut server = Server::launch(program, command, 0);
    server.wait_for_port();
    server
}

/// The first row of the server whose load is as expected.
fn wait_for(
    server: &Server,
    mut scan: impl FnMut() -> Vec<u8>,
    is: impl Fn(&Value) -> bool,
) -> Value {
    let end = Instant::now() + Duration::from_secs(30);
    loop {
        let row = rows_on(server.port, &scan()).remove(0);
        if is(&row["load"]) {
            return row;
        }
        assert!(Instant::now() < end, "{row}");
    }
}

fn once() -> Vec<u8> {
    scanner(&["--once"]).stdout
}

#[test]
fn a_server_takes_what_its_children_take() {
    let _turn = turn();
    // The child of its child holds it.
    let server = server("port / / memory");
    let is_large = |load: &Value| load["memory_bytes"].as_u64() > Some(BYTES / 2);
    let row = wait_for(&server, once, is_large);
    assert_eq!(row["load"]["processes"], 3, "{row}");
    assert_eq!(row["load"].get("cpu_percent"), None, "one look tells none");
    let alone = row["memory_bytes"].as_u64().unwrap();
    assert!(alone < BYTES / 2, "this is still the process alone: {row}");

    let found = scanner(&["find", &server.port.to_string()]).stdout;
    let found = String::from_utf8(found).unwrap();
    let mut words = found.lines().nth(1).unwrap().split_whitespace();
    let megabytes = words.find_map(|word| word.strip_suffix("MB")).unwrap();
    assert!(megabytes.parse::<u64>().unwrap() > 100, "{found}");
}

#[test]
fn a_server_is_busy_while_its_child_works() {
    let _turn = turn();
    let mut server = server("port / work");
    let mut stream = Stream::start();
    let busy = wait_for(
        &server,
        || stream.frame(),
        |load| load["cpu_percent"].is_u64(),
    );
    // One thread keeps one core busy, or a part of it if others want it too.
    let share = busy["load"]["cpu_percent"].as_u64().unwrap();
    assert!((10..=120).contains(&share), "{busy}");
    assert_eq!(busy["load"]["processes"], 2, "{busy}");

    let say_a_line = |server: &Server| writeln!(server.process.stdin.as_ref().unwrap());
    say_a_line(&server).unwrap();
    let is_idle = |load: &Value| load["cpu_percent"].as_u64().is_some_and(|share| share < 3);
    wait_for(&server, || stream.frame(), is_idle);
    say_a_line(&server).unwrap();
    wait_for(&server, || stream.frame(), |load| load["processes"] == 1);
    assert!(server.is_running());
}

#[test]
fn several_ports_of_one_process_have_the_same_load() {
    let _turn = turn();
    let server = server("port port");
    let loads = loads_of(&server, &["--once"]);
    assert_eq!(loads.len(), 2);
    assert_eq!(loads[0], loads[1]);
    assert_eq!(loads[0].1["processes"], 1);
}

/// Windows has no such port.
#[cfg(unix)]
#[test]
fn several_processes_at_one_port_count_once_each() {
    let _turn = turn();
    let heir = Program::named("worker");
    let server = Server::start("node", 0, &[SERVE, heir.path.to_str().unwrap()]);
    let loads = loads_of(&server, &["--once"]);
    assert_eq!(loads.len(), 1);
    assert_eq!(loads[0].1["processes"], 2);
}

/// The process of an engine holds the ports of all its containers.
#[test]
fn an_engine_for_containers_has_no_load() {
    let _turn = turn();
    let engine = Server::start("com.docker.backend", 0, &[SERVE]);
    assert_eq!(
        loads_of(&engine, &["--once"]),
        [("LISTEN".into(), Value::Null)]
    );
}

#[test]
fn only_whoever_listens_has_a_load() {
    let _turn = turn();
    // It has datagrams too, and both ends of a connection.
    let server = Server::start("node", 0, &[SERVE, BUSY]);
    let mut loads = loads_of(&server, &["--once", "--all"]);
    loads.sort_by(|(a, _), (b, _)| a.cmp(b));
    let is_there: Vec<_> = loads
        .iter()
        .map(|(state, load)| (state.as_str(), load.is_object()))
        .collect();
    let [open, listens] = [("ESTABLISHED", false), ("LISTEN", true)];
    assert_eq!(is_there, [open, open, listens, listens]);
}

/// The state and the load of each row that names the server's process.
fn loads_of(server: &Server, args: &[&str]) -> Vec<(String, Value)> {
    let frame: Value = serde_json::from_slice(&scanner(args).stdout).unwrap();
    let rows = frame["conns"].as_array().unwrap().iter();
    rows.filter(|row| row["pid"] == server.pid())
        .map(|row| (row["state"].as_str().unwrap().into(), row["load"].clone()))
        .collect()
}
