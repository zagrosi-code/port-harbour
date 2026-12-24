use std::net::TcpListener;
use std::process::{self, Command};
use std::sync::{Mutex, PoisonError};

use serde_json::Value;

/// Lets one test run at a time. A scanner that one test starts holds copies of the
/// other's sockets for a moment, and would count as their owner.
static TURN: Mutex<()> = Mutex::new(());

#[test]
fn once_preserves_socket_and_owner_fields() {
    let _turn = TURN.lock().unwrap_or_else(PoisonError::into_inner);
    let listener = TcpListener::bind(("127.0.0.1", 0)).expect("bind a loopback TCP listener");
    let address = listener.local_addr().unwrap();
    let output = Command::new(env!("CARGO_BIN_EXE_portharbour"))
        .arg("--once")
        .output()
        .expect("start the scanner");
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );

    let snapshot: Value = serde_json::from_slice(&output.stdout).expect("one JSON snapshot");
    assert_eq!(snapshot["listening_only"], true);
    assert!(snapshot["ts"].is_u64());
    assert!(snapshot["scan_ms"].is_u64());

    let local = address.to_string();
    let conn = snapshot["conns"]
        .as_array()
        .unwrap()
        .iter()
        .find(|conn| conn["local"] == local && conn["proto"] == "TCP")
        .expect("the snapshot contains the test listener");
    assert_eq!(conn["port"], address.port());
    assert_eq!(conn["state"], "LISTEN");
    assert_eq!(conn["ipv6"], false);
    assert_eq!(conn["remote"], "*:*");
    assert!(conn["service"].is_string());
    if address.port() >= 49152 && address.port() != 50000 {
        assert_eq!(conn["service"], "");
    }

    let owner = conn["process"].as_str().expect("process name or '?'");
    let user = conn["user"].as_str().expect("username or '?'");
    assert!(!owner.is_empty() && !user.is_empty());
    let pid = conn.get("pid").expect("the legacy pid field");
    if pid.is_null() {
        assert_eq!((owner, user), ("?", "?"));
    } else {
        assert_eq!(pid.as_u64(), Some(u64::from(process::id())));
    }
}

#[test]
fn count_clients_in_both_scan_modes() {
    use std::net::TcpStream;
    let _turn = TURN.lock().unwrap_or_else(PoisonError::into_inner);
    let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
    let address = listener.local_addr().unwrap();
    let _client = TcpStream::connect(address).unwrap();
    let _accepted = listener.accept().unwrap();
    for all in [false, true] {
        let mut command = Command::new(env!("CARGO_BIN_EXE_portharbour"));
        command.arg("--once");
        if all {
            command.arg("--all");
        }
        let out = command.output().unwrap();
        assert!(out.status.success());
        let frame: Value = serde_json::from_slice(&out.stdout).unwrap();
        let listener = frame["conns"]
            .as_array()
            .unwrap()
            .iter()
            .find(|r| {
                r["local"] == address.to_string() && r["state"] == "LISTEN" && r["proto"] == "TCP"
            })
            .unwrap();
        assert_eq!(listener["clients"], 1, "all={all}");
        assert!(listener.get("forward").is_none());
    }
}
