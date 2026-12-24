//! What a row says about its process.

mod support;

use std::net::{TcpListener, TcpStream, UdpSocket};

use serde_json::Value;
use support::server::{turn, Server, BUSY, CLIENT, SERVE};
use support::{rows_on, scanner};

#[test]
fn listeners_report_when_their_process_started_and_its_memory() {
    let _turn = turn();
    let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
    let port = listener.local_addr().unwrap().port();
    let _datagrams = UdpSocket::bind(("127.0.0.1", port)).unwrap();
    let _client = TcpStream::connect(("127.0.0.1", port)).unwrap();
    let _accepted = listener.accept().unwrap();
    let output = scanner(&["--once", "--all"]);

    let frame: Value = serde_json::from_slice(&output.stdout).unwrap();
    let now = frame["ts"].as_u64().unwrap();
    let rows = rows_on(port, &output.stdout);
    for proto in ["TCP", "UDP"] {
        let row = rows
            .iter()
            .find(|row| row["proto"] == proto && row["state"] == "LISTEN")
            .unwrap();
        // The system counts in whole seconds, and Linux from a rounded boot time.
        let started = row["started_at"].as_u64().expect("a start time");
        assert!(started <= now + 2_000, "{started} is after {now}");
        assert!(started > now - 3_600_000, "{started} is long before {now}");
        let memory = row["memory_bytes"].as_u64().expect("a size");
        assert!((100_000..1 << 40).contains(&memory), "{memory} bytes");
    }
    for row in frame["conns"].as_array().unwrap() {
        for key in ["started_at", "memory_bytes"] {
            let Some(value) = row.get(key) else { continue };
            assert!(
                value.as_u64() > Some(0),
                "an unknown {key} stays out: {row}"
            );
            assert!(row["pid"].is_u64() && row["state"] == "LISTEN", "{row}");
        }
    }
}

/// Reloading and preloading servers hand their socket to processes whose own
/// command line says nothing about the server.
#[test]
fn a_worker_on_its_parents_socket_is_named_after_it() {
    let _turn = turn();
    let worker = std::env::current_exe().unwrap();
    let mut server = Server::start("memcached", 0, &[SERVE, worker.to_str().unwrap()]);
    let rows = rows_on(server.port, &scanner(&["--once"]).stdout);
    assert!(
        rows.iter().any(|row| row["pid"] == server.pid()),
        "{rows:?}"
    );
    // macOS lists every process on a socket, Linux and Windows only one.
    assert_eq!(rows.len(), if cfg!(target_os = "macos") { 2 } else { 1 });
    for row in rows {
        assert_eq!(row["framework"], "Memcached", "{row}");
    }
    assert!(server.is_running());
}

/// A program that was just built tells its language only by its path.
#[test]
fn a_listener_can_be_known_by_the_path_of_its_program() {
    let _turn = turn();
    // Go's debugger gives such names.
    let server = Server::start("__debug_bin1", 0, &[SERVE]);
    let row = &rows_on(server.port, &scanner(&["--once"]).stdout)[0];
    assert_eq!(row["framework"], "Go", "{row}");
}

/// What a container publishes belongs to a process of its engine, and so do the
/// connections of that process.
#[test]
fn every_socket_of_a_container_engine_names_it() {
    let _turn = turn();
    let engine = Server::start("com.docker.backend", 0, &[SERVE, BUSY]);
    let look_alike = Server::start("com.docker.build", 0, &[SERVE]);
    let output = scanner(&["--once", "--all"]);

    let frame: Value = serde_json::from_slice(&output.stdout).unwrap();
    let rows = frame["conns"].as_array().unwrap();
    let mut kinds = Vec::new();
    for row in rows.iter().filter(|row| row["pid"] == engine.pid()) {
        assert_eq!(row["container_engine"], "docker", "{row}");
        kinds.push((row["proto"].as_str().unwrap(), row["state"] == "LISTEN"));
    }
    kinds.sort_unstable();
    let connection = ("TCP", false);
    let listeners = [("TCP", true), ("UDP", true)];
    assert_eq!(kinds, [[connection; 2], listeners].concat());
    let row = &rows_on(look_alike.port, &output.stdout)[0];
    assert!(row.get("container_engine").is_none(), "{row}");
}

/// An engine that publishes nothing at the moment still has connections.
#[test]
fn an_engine_that_listens_nowhere_is_named_too() {
    let _turn = turn();
    let host = TcpListener::bind(("127.0.0.1", 0)).unwrap();
    let port = host.local_addr().unwrap().port();
    let client = |name, arg| Server::start(name, port, &[SERVE, CLIENT, arg]);
    // Linux cuts the first and the last name to the same 15 characters. The other
    // two differ in their last argument only.
    let clients = [
        (client("com.docker.backend", "run/any.sock"), Some("docker")),
        (client("gvproxy", "run/podman.sock"), Some("podman")),
        (client("gvproxy", "run/any.sock"), None),
        (client("com.docker.backup", "run/podman.sock"), None),
    ];
    let output = scanner(&["--once", "--all"]);

    let frame: Value = serde_json::from_slice(&output.stdout).unwrap();
    let rows = frame["conns"].as_array().unwrap();
    for (client, engine) in clients {
        let mut own = rows.iter().filter(|row| row["pid"] == client.pid());
        let row = own.next().unwrap();
        assert_eq!(row["state"], "ESTABLISHED", "{row}");
        let named = row.get("container_engine").and_then(Value::as_str);
        assert_eq!(named, engine, "{row}");
        assert!(own.next().is_none());
    }
}

/// Start scripts and version managers become the server that they start, under the
/// number that a running scanner knows already.
#[cfg(unix)]
mod successors {
    use std::io::{BufRead, BufReader, Write};
    use std::process::{Child, ChildStdout, Command, Stdio};
    use std::time::{SystemTime, UNIX_EPOCH};

    use serde_json::{json, Value};

    use crate::support::rows_on;
    use crate::support::server::{turn, Program, Server, SERVE};

    struct Stream {
        scanner: Child,
        output: BufReader<ChildStdout>,
    }

    impl Stream {
        fn start() -> Self {
            let mut scanner = Command::new(env!("CARGO_BIN_EXE_portharbour"))
                .args(["--stream", "--interval", "100"])
                .stdin(Stdio::null())
                .stdout(Stdio::piped())
                .spawn()
                .unwrap();
            let output = BufReader::new(scanner.stdout.take().unwrap());
            Self { scanner, output }
        }

        /// A frame whose scan began after this call.
        fn frame(&mut self) -> Vec<u8> {
            let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap();
            loop {
                let mut line = Vec::new();
                self.output.read_until(b'\n', &mut line).unwrap();
                let frame: Value = serde_json::from_slice(&line).expect("one JSON frame");
                let [ended, took] = ["ts", "scan_ms"].map(|key| frame[key].as_u64().unwrap());
                // Both are rounded down, so the start can seem a millisecond later.
                if u128::from(ended - took) > now.as_millis() + 1 {
                    return line;
                }
            }
        }
    }

    impl Drop for Stream {
        fn drop(&mut self) {
            let _ = self.scanner.kill();
            let _ = self.scanner.wait();
        }
    }

    #[test]
    fn a_running_scanner_sees_what_a_process_became() {
        let _turn = turn();
        let mut stream = Stream::start();
        for (name, key, value) in [
            ("memcached", "framework", json!("Memcached")),
            ("ssh", "forward", json!({"kind": "ssh"})),
            ("gvproxy", "container_engine", json!("podman")),
        ] {
            let program = Program::named(name);
            let mut script = Command::new("sh");
            script
                .args(["-c", r#"read go; exec "$0" "$@""#])
                .arg(&program.path)
                .args([SERVE, "run/podman.sock"]);
            let mut server = Server::launch(program, script, 0);
            stream.frame();

            let mut input = server.process.stdin.as_ref().unwrap();
            writeln!(input).unwrap();
            server.wait_for_port();
            let row = &rows_on(server.port, &stream.frame())[0];
            assert_eq!(row["pid"], server.pid());
            assert_eq!(row["process"], name);
            assert_eq!(row[key], value, "{row}");
        }
    }

    #[test]
    fn a_listener_that_becomes_another_program_is_read_again() {
        let _turn = turn();
        let mut stream = Stream::start();
        let server = Server::start("memcached", 0, &[SERVE]);
        let row = &rows_on(server.port, &stream.frame())[0];
        assert_eq!(row["framework"], "Memcached");

        let next = Program::named("redis-server");
        let mut input = server.process.stdin.as_ref().unwrap();
        writeln!(input, "{}", next.path.display()).unwrap();
        let row = (0..50)
            .flat_map(|_| rows_on(server.port, &stream.frame()))
            .find(|row| row["process"] == "redis-server")
            .expect("the new name");
        assert_eq!(row["pid"], server.pid());
        assert_eq!(row["framework"], "Redis");
    }
}
