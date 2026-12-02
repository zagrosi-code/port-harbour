use std::net::TcpListener;
use std::process::{self, Command};

use serde_json::Value;

#[test]
fn once_preserves_socket_and_owner_fields() {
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
