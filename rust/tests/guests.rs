//! Who gets in through a tunnel, read from the real command lines of the tools. None of them
//! is ever opened: programs of our own play the tools and stay on this computer.

mod support;
#[path = "support/tool.rs"]
mod tool;

use std::env::consts::EXE_SUFFIX;
use std::io::{BufRead, BufReader};
use std::path::Path;
use std::process::{Child, Command, Stdio};

use serde_json::{json, Value};
use support::server::{turn, Program, Server, SERVE};
use support::{rows_on, scanner};
use tool::{assert_discreet, listening, tool, HOST, TOKEN};

/// Where npm keeps localtunnel for everybody. The file need not be there.
const LT: &str = "/usr/local/lib/node_modules/localtunnel/bin/lt.js";

/// The command lines of tunnels by who gets in, if that is not anybody. `PORT` is that of a
/// server.
const TUNNELS: [(Option<&str>, &[&str]); 5] = [
    (
        None,
        &[
            "node LT --port PORT --subdomain HOST",
            "bore local PORT --to bore.pub --secret TOKEN",
            "zrok share public http://localhost:PORT --headless",
            "devtunnel host -p 1 PORT --allow-anonymous",
        ],
    ),
    (
        Some("unknown"),
        &[
            "node LT -p PORT --host https://HOST",
            "bore local -t HOST PORT",
            "devtunnel host HOST --port-numbers PORT",
            "ssh -N -R 80:localhost:PORT TOKEN@HOST",
            "ssh -oRemoteForward=80_127.0.0.1:PORT HOST",
        ],
    ),
    (
        Some("password"),
        &["zrok share public PORT --basic-auth dev:TOKEN"],
    ),
    (
        Some("token"),
        &["zrok2 share private --share-token TOKEN PORT"],
    ),
    (
        Some("account"),
        &[
            "devtunnel host -p PORT --protocol http --expiration 2d",
            "ngrok http PORT --url https://HOST --oauth google",
        ],
    ),
];

/// A command line with the name of its tool and with who gets in.
type Tunnel = (&'static str, &'static str, Option<&'static str>);

fn tunnels() -> impl Iterator<Item = Tunnel> {
    let lines = |(guests, lines): &'static (_, &'static [&str])| {
        lines.iter().map(|line| (*line, tool_of(line), *guests))
    };
    TUNNELS.iter().flat_map(lines)
}

fn tool_of(line: &str) -> &str {
    match line.split(' ').next().unwrap() {
        "node" => "localtunnel",
        "zrok2" => "zrok",
        name => name,
    }
}

/// The words of a command line, with a value for all that stands for one. A `_` stands for a
/// space inside a word.
fn words(line: &str, port: u16) -> Vec<String> {
    let fill = |word: &str| {
        word.replace('_', " ")
            .replace("PORT", &port.to_string())
            .replace("HOST", HOST)
            .replace("TOKEN", TOKEN)
            .replace("LT", LT)
    };
    line.split(' ').map(fill).collect()
}

/// The tool of a command line, for the server at `port`. It is not started yet.
fn prepared(line: &str, port: u16) -> (Program, Command) {
    let words = words(line, port);
    let args: Vec<_> = words[1..].iter().map(String::as_str).collect();
    tool(&words[0], &args)
}

fn server() -> Server {
    Server::start("node", 0, &[SERVE])
}

/// All the tools, each with a listener of its own.
fn started(servers: &[Server]) -> Vec<Server> {
    let start = |((line, ..), server): (Tunnel, &Server)| listening(prepared(line, server.port));
    tunnels().zip(servers.iter().cycle()).map(start).collect()
}

/// A command that leaves the work to a service, and holds no socket.
struct Quiet {
    process: Child,
    _program: Program,
}

impl Quiet {
    fn start(line: &str, port: u16) -> Self {
        let built = Path::new(env!("CARGO_BIN_EXE_portharbour")).with_file_name("examples");
        let quiet = built.join(format!("quiet{EXE_SUFFIX}"));
        // Cargo builds the examples for a whole test run only.
        assert!(quiet.is_file(), "run `cargo build --example quiet` first");
        let words = words(line, port);
        let program = Program::copy(&quiet, &words[0]);
        let mut process = Command::new(&program.path)
            .args(&words[1..])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        let mut said = String::new();
        let mut output = BufReader::new(process.stdout.as_mut().unwrap());
        output.read_line(&mut said).unwrap();
        assert_eq!(said.trim(), "ready");
        Self {
            process,
            _program: program,
        }
    }
}

impl Drop for Quiet {
    fn drop(&mut self) {
        // Waiting closes its input, which ends it.
        let _ = self.process.wait();
    }
}

/// What the row of a server says of the tunnel that opens it.
fn opening(row: &Value) -> [Value; 3] {
    ["internet", "opened_by", "opened_to"].map(|key| row[key].clone())
}

fn told(tool: &str, guests: Option<&str>) -> [Value; 3] {
    match guests {
        None => [json!(tool), json!(null), json!(null)],
        // Extensions up to 0.4.0 know this one, and call all of its tunnels open.
        Some(guests) if tool == "ngrok" => [json!(tool), json!(null), json!(guests)],
        Some(guests) => [json!(null), json!(tool), json!(guests)],
    }
}

const NOTHING: [Value; 3] = [Value::Null, Value::Null, Value::Null];

#[test]
fn a_server_tells_the_tool_that_opens_it_and_who_gets_in() {
    let _turn = turn();
    let servers: Vec<_> = tunnels().map(|_| server()).collect();
    let untouched = server();
    let _tools = started(&servers);
    let frame = scanner(&["--once"]).stdout;
    for ((line, tool, guests), server) in tunnels().zip(&servers) {
        let row = &rows_on(server.port, &frame)[0];
        assert_eq!(opening(row), told(tool, guests), "{line}");
        assert_eq!(row.get("tunnel"), None, "{line}");
    }
    assert_eq!(opening(&rows_on(untouched.port, &frame)[0]), NOTHING);
}

#[test]
fn a_tool_without_a_socket_counts_as_long_as_it_runs() {
    let _turn = turn();
    let server = server();
    let funnel = Quiet::start("tailscale funnel PORT", server.port);
    let serve = Quiet::start("tailscale serve --https 8443 localhost:PORT", server.port);
    let mut stream = Command::new(env!("CARGO_BIN_EXE_portharbour"))
        .args(["--stream", "--interval", "100"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let mut frames = BufReader::new(stream.stdout.take().unwrap());
    let mut next = || {
        let mut frame = String::new();
        frames.read_line(&mut frame).unwrap();
        opening(&rows_on(server.port, frame.as_bytes())[0])
    };
    let mut after = |last: &[Value; 3]| (0..50).map(|_| next()).find(|now| now != last);
    // Of the two, the one that lets the most in is told.
    let both = after(&NOTHING).unwrap();
    drop(funnel);
    let one = after(&both).unwrap();
    drop(serve);
    let none = after(&one);
    stream.kill().unwrap();
    stream.wait().unwrap();

    assert_eq!(both, told("tailscale", None));
    assert_eq!(one, told("tailscale", Some("account")));
    assert_eq!(none, Some(NOTHING));
}

#[test]
fn whatever_keeps_a_tunnel_open_is_not_stopped() {
    let _turn = turn();
    let servers = [server()];
    let mut tools = started(&servers);
    let frame = scanner(&["--once"]).stdout;
    for ((line, tool, _), process) in tunnels().zip(&mut tools) {
        let row = &rows_on(process.port, &frame)[0];
        // A listener of ssh is a forward, and says so.
        let said = if tool == "ssh" {
            &row["forward"]["kind"]
        } else {
            &row["tunnel"]
        };
        assert_eq!(*said, tool, "{line}");
        let answer = scanner(&["kill", &process.port.to_string(), "--yes", "--json"]);
        assert_eq!(answer.status.code(), Some(2), "{line}");
        let answer: Value = serde_json::from_slice(&answer.stdout).unwrap();
        assert_eq!(
            (&answer["signalled"], &answer["reason"]),
            (&json!(false), &json!("forward")),
            "{line}"
        );
        assert!(process.is_running(), "{line}");
    }
}

/// `ssh -R` listens nowhere here, and only its connection shows it.
#[test]
fn a_connection_that_carries_a_tunnel_says_so() {
    let _turn = turn();
    let server = server();
    let (program, mut command) = prepared("ssh -N -R 8080:localhost:PORT HOST", server.port);
    command.env("PORTHARBOUR_TEST_CLIENT", "1");
    let mut ssh = Server::launch(program, command, server.port);
    ssh.wait_for_port();
    let frame = scanner(&["--once", "--all"]).stdout;
    let connection = &rows_on(ssh.port, &frame)[0];
    assert_eq!(
        (&connection["tunnel"], &connection["pid"]),
        (&json!("ssh"), &json!(ssh.pid()))
    );
    let mut rows = rows_on(server.port, &frame).into_iter();
    let row = rows.find(|row| row["state"] == "LISTEN").unwrap();
    assert_eq!(opening(&row), told("ssh", Some("unknown")));
}

#[test]
fn nothing_else_of_their_command_lines_is_printed() {
    let _turn = turn();
    let servers = [server()];
    let tools = started(&servers);
    assert_discreet(tools[0].port);
    assert_discreet(servers[0].port);
}
