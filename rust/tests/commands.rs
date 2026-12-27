//! The commands for scripts: what they print, how they end and what they refuse.

#[path = "support/commands.rs"]
mod commands;
#[path = "support/start.rs"]
mod start;
mod support;

use std::net::{TcpListener, UdpSocket};
use std::time::Duration;

use commands::{code, free_port, text, SECRET};
use serde_json::{json, Value};
use start::start;
use support::server::{turn, Server, SERVE};
use support::{rows_on, scanner};

#[test]
fn help_names_the_commands_and_their_exit_codes() {
    let _turn = turn();
    let help = text(&scanner(&["--help"]).stdout);
    for command in ["list", "find", "wait", "check", "kill"] {
        assert!(help.contains(&format!("\n  {command} ")), "{help}");
        let output = scanner(&[command, "--help"]);
        assert_eq!(code(&output), Some(0));
        let help = text(&output.stdout);
        for part in ["Exit codes", "0  done", "1  nothing found", "2  refused"] {
            assert!(help.contains(part), "{part} in {help}");
        }
        // Where there is a column for the memory, it needs some words.
        let memory = "MEMORY is that of the processes at the port with all that they started.";
        assert_eq!(help.contains(memory), ["list", "find"].contains(&command));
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
        vec!["check", ".", "--timeout", "5"],
        vec!["check", ".", "--wait", "--timeout", "-1"],
        vec!["check", ".", ".."],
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
    let mut server = Server::start("memcached", 0, &[SERVE, "--skip", SECRET]);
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
    assert!(server.is_running(), "looking leaves a server alone");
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
