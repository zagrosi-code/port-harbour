//! Tunnels to the internet, read from the real command lines of their tools. None is ever
//! opened: a program of our own plays the tools, and it only holds a socket on this
//! computer.

mod support;
#[path = "support/tool.rs"]
mod tool;

use std::io::{BufRead, BufReader};
use std::process::{Child, ChildStdout, Command, Stdio};

use serde_json::{json, Value};
use support::server::{turn, Server, SERVE};
use support::{rows_on, scanner};
use tool::{assert_discreet, listening, tool, HOST, TOKEN};

fn server() -> Server {
    Server::start("node", 0, &[SERVE])
}

/// The row of a listener in a plain scan.
fn row(port: u16) -> Value {
    rows_on(port, &scanner(&["--once"]).stdout).remove(0)
}

/// A scanner that prints one frame after the other.
struct Stream {
    process: Child,
    frames: BufReader<ChildStdout>,
}

impl Stream {
    fn start() -> Self {
        let mut process = Command::new(env!("CARGO_BIN_EXE_portharbour"))
            .args(["--stream", "--interval", "100"])
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        let frames = BufReader::new(process.stdout.take().unwrap());
        Self { process, frames }
    }

    /// Waits until a frame says this about who opens `port` to the internet.
    fn wait_for(&mut self, port: u16, tool: Value) {
        for _ in 0..100 {
            let mut frame = String::new();
            self.frames.read_line(&mut frame).unwrap();
            if rows_on(port, frame.as_bytes())[0]["internet"] == tool {
                return;
            }
        }
        panic!("no frame says {tool}");
    }
}

impl Drop for Stream {
    fn drop(&mut self) {
        self.process.kill().unwrap();
        self.process.wait().unwrap();
    }
}

#[test]
fn a_server_is_open_to_the_internet_as_long_as_a_tunnel_names_its_port() {
    let _turn = turn();
    let (open, closed) = (server(), server());
    let mut stream = Stream::start();
    stream.wait_for(open.port, Value::Null);

    let url = format!("http://localhost:{}", open.port);
    let mut tunnel = listening(tool("cloudflared", &["tunnel", "--url", &url]));
    stream.wait_for(open.port, json!("cloudflared"));
    assert_eq!(row(open.port)["internet"], "cloudflared");
    assert_eq!(row(open.port).get("tunnel"), None);
    assert_eq!(row(closed.port).get("internet"), None);

    // Its own page is open to this computer only, but ending the process ends the tunnel.
    let page = row(tunnel.port);
    assert_eq!(
        (&page["tunnel"], page.get("internet")),
        (&json!("cloudflared"), None)
    );
    let answer = scanner(&["kill", &tunnel.port.to_string(), "--yes", "--json"]);
    let answer: Value = serde_json::from_slice(&answer.stdout).unwrap();
    assert_eq!(
        (&answer["signalled"], &answer["reason"]),
        (&json!(false), &json!("forward"))
    );
    assert!(tunnel.is_running());

    drop(tunnel);
    stream.wait_for(open.port, Value::Null);
}

/// Only Linux lets a test listen to the network without a question to the user.
#[cfg(target_os = "linux")]
#[test]
fn a_tunnel_can_lead_to_another_address_of_this_computer() {
    let _turn = turn();
    let open = Server::start("node", 0, &[SERVE, support::server::OPEN]);
    let opened_by = || {
        let frame: Value = serde_json::from_slice(&scanner(&["--once"]).stdout).unwrap();
        let mut rows = frame["conns"].as_array().unwrap().iter();
        rows.find(|row| row["pid"] == open.pid()).unwrap()["internet"].clone()
    };
    // Nothing is sent: this only asks from which address the system would. Without a network
    // there is none.
    let socket = std::net::UdpSocket::bind("0.0.0.0:0").unwrap();
    let route = socket.connect("192.0.2.1:9");
    let own = route.is_ok().then(|| socket.local_addr().unwrap().ip());
    let own = own.map(|own| (own, json!("cloudflared")));
    let foreign = ([192, 0, 2, 1].into(), json!(null));
    for (host, expected) in own.into_iter().chain([foreign]) {
        let url = format!("http://{host}:{}", open.port);
        let _tunnel = listening(tool("cloudflared", &["tunnel", "--url", &url]));
        assert_eq!(opened_by(), expected, "{url}");
    }
    assert_eq!(opened_by(), json!(null));
}

#[test]
fn a_tunnel_counts_that_listens_nowhere_itself() {
    let _turn = turn();
    let open = server();
    let port = open.port.to_string();
    let (program, mut command) = tool("ngrok", &["http", &port, "--log=stdout"]);
    command.env("PORTHARBOUR_TEST_CLIENT", "1");
    let mut agent = Server::launch(program, command, open.port);
    agent.wait_for_port();
    assert_eq!(row(open.port)["internet"], "ngrok");

    let all = scanner(&["--once", "--all"]).stdout;
    let connection = &rows_on(agent.port, &all)[0];
    assert_eq!(
        (&connection["tunnel"], &connection["pid"]),
        (&json!("ngrok"), &json!(agent.pid()))
    );
}

#[test]
fn nothing_else_of_a_tunnels_command_line_is_printed() {
    let _turn = turn();
    let open = server();
    let url = format!("http://localhost:{}", open.port);
    let port = open.port.to_string();
    let public = format!("https://{HOST}");
    let target = format!("{TOKEN}@{HOST}");
    for (name, args) in [
        (
            "cloudflared",
            vec![
                "tunnel",
                "--url",
                &url,
                "--hostname",
                HOST,
                "run",
                "--token",
                TOKEN,
            ],
        ),
        (
            "ngrok",
            vec!["http", &port, "--url", &public, "--authtoken", TOKEN],
        ),
        (
            "autossh",
            vec!["-M", "20000", "-N", "-R", "8080:localhost:80", &target],
        ),
    ] {
        let tunnel = listening(tool(name, &args));
        assert_eq!(row(tunnel.port)["tunnel"], name);
        assert_discreet(tunnel.port);
        assert_discreet(open.port);
    }
}
