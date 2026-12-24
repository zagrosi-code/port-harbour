//! Forwards of other tools than ssh and kubectl, read from their real command lines.

mod support;
#[path = "support/tool.rs"]
mod tool;

use std::net::TcpListener;

use serde_json::{json, Value};
use support::server::{turn, Server, SERVE};
use support::{rows_on, scanner};
use tool::{assert_discreet, listening, tool, HOST, TOKEN};

/// The environment that tells what a process of VS Code runs.
const ENTRY: &str = "VSCODE_ESM_ENTRYPOINT";
const VSCODE_ARGS: [&str; 4] = [
    "--type=utility",
    "--utility-sub-type=node.mojom.NodeService",
    "--lang=en-US",
    "--service-sandbox-type=none",
];

/// A forward of every tool, and how the scanner has to describe it.
fn forwards() -> Vec<(Server, Value)> {
    let socat_target = format!("TCP:{HOST}:5432");
    let response = format!(r#"{{"SessionId":"dev-1","TokenValue":"{TOKEN}"}}"#);
    let request = format!(
        r#"{{"Target":"i-1","DocumentName":"AWS-StartPortForwardingSessionToRemoteHost","Parameters":{{"host":["{HOST}"],"portNumber":["5432"],"localPortNumber":["15432"]}}}}"#
    );
    let endpoint = format!("https://{HOST}");
    let instance = format!("{HOST}:region:main");
    let cluster = format!("projects/{HOST}/locations/a/clusters/b/instances/c");
    let script = "/opt/google-cloud-sdk/lib/gcloud.py";
    let mut started = Vec::new();
    for (name, args, relay) in [
        (
            "socat",
            vec!["-d", "TCP-LISTEN:15432,fork,reuseaddr", &socat_target],
            json!({"kind": "socat", "target_port": 5432}),
        ),
        (
            "cloudflared",
            vec![
                "access",
                "tcp",
                "--hostname",
                HOST,
                "--url",
                "localhost:15432",
                "--service-token-secret",
                TOKEN,
            ],
            json!({"kind": "cloudflared"}),
        ),
        (
            "session-manager-plugin",
            vec![
                &response,
                "eu-west-1",
                "StartSession",
                "",
                &request,
                &endpoint,
            ],
            json!({"kind": "AWS SSM", "target_port": 5432}),
        ),
        (
            "cloud-sql-proxy",
            vec!["--token", TOKEN, "--port", "15432", &instance],
            json!({"kind": "Cloud SQL"}),
        ),
        (
            "alloydb-auth-proxy",
            vec!["--token", TOKEN, &cluster],
            json!({"kind": "AlloyDB"}),
        ),
        (
            "cloud-run-proxy",
            vec!["-host", &endpoint, "-token", TOKEN],
            json!({"kind": "Cloud Run"}),
        ),
        (
            "python3.12",
            vec![script, "compute", "start-iap-tunnel", HOST, "22"],
            json!({"kind": "gcloud", "target_port": 22}),
        ),
        (
            "wslrelay",
            vec!["--mode", "1", "--vm-id", HOST],
            json!({"kind": "WSL"}),
        ),
    ] {
        started.push((listening(tool(name, &args)), relay));
    }
    let (program, mut command) = tool("code", &VSCODE_ARGS);
    command.env(
        ENTRY,
        "vs/code/electron-utility/sharedProcess/sharedProcessMain",
    );
    command.env("PRIVATE", format!("{TOKEN} {HOST}"));
    started.push((listening((program, command)), json!({"kind": "VS Code"})));
    started
}

fn row(server: &Server) -> Value {
    let row = rows_on(server.port, &scanner(&["--once"]).stdout).remove(0);
    assert_eq!(row["pid"], server.pid());
    row
}

/// Asks to stop the process on `port`, without being asked back.
fn kill(port: u16) -> Value {
    let output = scanner(&["kill", &port.to_string(), "--yes", "--json"]);
    serde_json::from_slice(&output.stdout).unwrap()
}

#[test]
fn the_forward_of_every_tool_is_told_and_left_alone() {
    let _turn = turn();
    let forwards = forwards();
    let frame = scanner(&["--once"]).stdout;
    for (mut server, relay) in forwards {
        let row = &rows_on(server.port, &frame)[0];
        assert_eq!((&row["relay"], row.get("tunnel")), (&relay, None), "{row}");
        // Extensions up to 0.3.0 drop a frame with a forward that they do not know.
        assert_eq!(row.get("forward"), None, "{relay}");
        let answer = kill(server.port);
        assert_eq!(
            (&answer["signalled"], &answer["reason"]),
            (&json!(false), &json!("forward")),
            "{relay}"
        );
        assert!(server.is_running(), "{relay}");
    }
    let ssh = row(&Server::start("ssh", 0, &[SERVE]));
    assert_eq!(ssh["forward"], json!({"kind": "ssh"}));
    assert_eq!(ssh.get("relay"), None);
}

#[test]
fn a_process_that_forwards_is_left_alone_where_no_listener_shows_it() {
    let _turn = turn();
    // For every client, socat starts a process that has the connection only.
    let open = Server::start("node", 0, &[SERVE]);
    let (program, mut command) = tool("socat", &["TCP-LISTEN:15432,fork", "TCP:127.0.0.1:80"]);
    command.env("PORTHARBOUR_TEST_CLIENT", "1");
    let mut child = Server::launch(program, command, open.port);
    child.wait_for_port();
    let all = scanner(&["--once", "--all"]).stdout;
    let connection = &rows_on(child.port, &all)[0];
    assert_eq!(
        (&connection["pid"], &connection["tunnel"]),
        (&json!(child.pid()), &json!("socat"))
    );

    // This proxy offers files, and only its own page is at a port.
    let free = TcpListener::bind(("127.0.0.1", 0)).unwrap();
    let port = free.local_addr().unwrap().port();
    drop(free);
    let page = ["--health-check", "--http-port", &port.to_string()].map(str::to_owned);
    let args = ["--unix-socket", "/cloudsql", "a:b:c"].into_iter();
    let args: Vec<_> = args.chain(page.iter().map(String::as_str)).collect();
    let (program, command) = tool("cloud-sql-proxy", &args);
    let mut proxy = Server::launch(program, command, port);
    proxy.wait_for_port();
    let page = row(&proxy);
    assert_eq!(
        (page.get("relay"), &page["tunnel"]),
        (None, &json!("Cloud SQL"))
    );
    let answer = kill(port);
    assert_eq!(answer["reason"], "forward");
    // What it forwards may well be out of reach for the internet.
    let words = "Stop this forward or tunnel in the tool that started it";
    assert_eq!(answer["message"], words);
    assert!(proxy.is_running());
}

#[test]
fn a_tool_that_forwards_nothing_is_a_server_like_others() {
    let _turn = turn();
    let mut shell = listening(tool(
        "socat",
        &["TCP-LISTEN:2323,reuseaddr", "EXEC:/bin/cat"],
    ));
    assert_eq!(row(&shell).get("relay"), None);
    assert_eq!(kill(shell.port)["signalled"], true);
    shell.process.wait().unwrap();

    let (program, mut command) = tool("code", &VSCODE_ARGS);
    command.env(ENTRY, "vs/workbench/api/node/extensionHostProcess");
    let extension_host = listening((program, command));
    assert_eq!(row(&extension_host).get("relay"), None);
}

#[test]
fn nothing_else_of_a_command_line_is_printed() {
    let _turn = turn();
    for (server, _) in forwards() {
        assert_discreet(server.port);
    }
}
