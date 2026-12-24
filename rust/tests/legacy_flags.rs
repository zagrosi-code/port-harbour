//! What every released extension relies on: the flags, the frame they print and
//! how the process ends.

use std::io::{BufRead, BufReader, Read};
use std::net::{TcpListener, TcpStream};
use std::process::{Command, Output, Stdio};

use serde_json::Value;

fn scanner(args: &[&str]) -> Command {
    let mut command = Command::new(env!("CARGO_BIN_EXE_portharbour"));
    command.args(args).stdin(Stdio::null());
    command
}

fn run(args: &[&str]) -> Output {
    scanner(args).output().expect("start the scanner")
}

fn frame(line: &str) -> Value {
    let frame: Value = serde_json::from_str(line).expect("one JSON object per line");
    let mut keys: Vec<_> = frame.as_object().unwrap().keys().collect();
    keys.sort();
    assert_eq!(keys, ["conns", "listening_only", "scan_ms", "ts"]);
    assert!(frame["ts"].is_u64() && frame["scan_ms"].is_u64());
    for row in frame["conns"].as_array().unwrap() {
        for key in [
            "proto", "state", "process", "user", "local", "remote", "service",
        ] {
            assert!(row[key].is_string(), "{key} in {row}");
        }
        assert!(row["port"].is_u64() && row["ipv6"].is_boolean(), "{row}");
        let pid = row.get("pid").expect("pid is always present");
        assert!(pid.is_u64() || pid.is_null(), "{row}");
        for key in ["framework", "project", "project_root"] {
            assert!(row.get(key).is_none_or(Value::is_string), "{key} in {row}");
        }
    }
    frame
}

fn has_row(frame: &Value, local: &str, state: &str) -> bool {
    frame["conns"]
        .as_array()
        .unwrap()
        .iter()
        .any(|row| row["local"] == local && row["state"] == state)
}

#[test]
fn once_prints_one_frame_and_all_adds_open_connections() {
    let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
    let local = listener.local_addr().unwrap().to_string();
    let _client = TcpStream::connect(&local).unwrap();
    let _accepted = listener.accept().unwrap();
    // `--once` wins when both modes are given.
    for (args, all) in [
        (vec!["--once"], false),
        (vec!["--once", "--all"], true),
        (vec!["--stream", "--once", "--interval", "0"], false),
        (vec!["--once", "--no-banner", "--no-stats"], false),
    ] {
        let output = run(&args);
        assert_eq!(output.status.code(), Some(0), "{args:?}");
        assert!(output.stderr.is_empty(), "{args:?}");
        let text = String::from_utf8(output.stdout).unwrap();
        assert_eq!(text.lines().count(), 1, "{args:?}");
        assert!(text.ends_with('\n'));
        let frame = frame(&text);
        assert_eq!(frame["listening_only"], !all, "{args:?}");
        assert!(has_row(&frame, &local, "LISTEN"), "{args:?}");
        assert_eq!(has_row(&frame, &local, "ESTABLISHED"), all, "{args:?}");
    }
}

#[test]
fn stream_prints_a_frame_per_line_until_it_is_stopped() {
    let mut child = scanner(&["--stream", "--interval", "100", "--all"])
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    // Keep the pipe open: a closed one ends the stream by itself.
    let mut pipe = BufReader::new(child.stdout.take().unwrap());
    let frames: Vec<Value> = pipe
        .by_ref()
        .lines()
        .take(3)
        .map(|line| frame(&line.unwrap()))
        .collect();
    assert!(
        child.try_wait().unwrap().is_none(),
        "the stream keeps going"
    );
    child.kill().unwrap();
    child.wait().unwrap();
    assert_eq!(frames.len(), 3);
    assert!(frames.iter().all(|frame| frame["listening_only"] == false));
    assert!(frames
        .windows(2)
        .all(|pair| pair[1]["ts"].as_u64() >= pair[0]["ts"].as_u64()));
}

#[test]
fn wrong_flags_are_usage_errors() {
    for args in [
        vec!["--nonsense"],
        vec!["--interval"],
        vec!["--interval", "soon"],
        vec!["--once", "stray"],
    ] {
        let output = run(&args);
        assert_eq!(output.status.code(), Some(2), "{args:?}");
        assert!(output.stdout.is_empty(), "{args:?}");
        assert!(!output.stderr.is_empty(), "{args:?}");
    }
    for flag in ["--help", "--version"] {
        assert_eq!(run(&[flag]).status.code(), Some(0), "{flag}");
    }
}
