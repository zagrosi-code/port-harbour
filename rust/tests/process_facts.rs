//! What a listener row says about its process.

mod support;

use std::net::{TcpListener, TcpStream, UdpSocket};

use serde_json::Value;
use support::{rows_on, scanner, turn, Server, SERVE};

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
    let rows = rows_on(port, &output);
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
    let rows = rows_on(server.port, &scanner(&["--once"]));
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
