//! `check`: what it says of the ports that a project expects, and how it ends.

#[path = "support/commands.rs"]
mod commands;
#[path = "support/start.rs"]
mod start;
mod support;
#[path = "support/work.rs"]
mod work;

use std::fs;
use std::path::Path;
use std::process::{Command, Output};
use std::thread::sleep;
use std::time::Duration;

use commands::{code, free_port, text, SECRET};
use serde_json::{json, Value};
use start::start;
use support::server::{turn, Server, SERVE};
use support::{rows_on, scanner};
use work::Work;

const SUGGEST: &str = "Port Harbour: Suggest Expected Ports…";

fn answer(output: &Output) -> Value {
    serde_json::from_slice(&output.stdout).unwrap_or_else(|error| {
        let said = String::from_utf8_lossy(&output.stderr);
        panic!("{error}: {said}")
    })
}

/// The lines of an answer, each as its columns.
fn lines(output: &Output) -> Vec<Vec<String>> {
    let columns = |line: &str| {
        let cells = line.split("  ").map(str::trim);
        let cells = cells.filter(|cell| !cell.is_empty());
        cells.map(str::to_owned).collect()
    };
    text(&output.stdout).lines().map(columns).collect()
}

fn line(port: u16, rest: [&str; 3]) -> Vec<String> {
    let mut line = vec![port.to_string()];
    line.extend(rest.map(str::to_owned));
    line
}

#[test]
fn each_port_has_a_line_that_tells_who_is_there() {
    let _turn = turn();
    let work = Work::new();
    let own = work.serve("shop", 0);
    // The mark turns the text after it around.
    let other = work.serve("blog\u{202e}golb", 0);
    let cache = Server::start("memcached", 0, &[SERVE, "--skip", SECRET]);
    let nobody = free_port();
    let ports = [
        (own.port, "Web app"),
        (other.port, "API"),
        (cache.port, ""),
        (nobody, "Mail"),
    ];
    work.expect("shop", &ports);
    let mut expected = [
        line(own.port, ["up", "Web app", "Express · shop"]),
        line(other.port, ["taken", "API", "Express · blog\u{fffd}golb"]),
        line(cache.port, ["unclear", "-", "Memcached"]),
        line(nobody, ["missing", "Mail", "-"]),
    ];
    expected.sort_by_key(|line| line[0].parse::<u16>().unwrap());

    let output = work.check("shop", &[]);
    assert_eq!(lines(&output), expected);
    assert_eq!(code(&output), Some(1));
    assert!(output.stderr.is_empty(), "{}", text(&output.stderr));

    let printed = work.check("shop", &["--json"]);
    assert_eq!(code(&printed), Some(1));
    let answer = answer(&printed);
    let settings = Path::new(answer["settings"].as_str().unwrap()).canonicalize();
    let file = work.at("shop/.vscode/settings.json").canonicalize();
    assert_eq!(settings.unwrap(), file.unwrap());
    for (key, value) in [
        ("expected", json!(4)),
        ("present", json!(2)),
        ("timed_out", json!(false)),
        ("waited_ms", json!(0)),
        ("left_out", json!([])),
    ] {
        assert_eq!(answer[key], value, "{key}");
    }
    let list = scanner(&["list", "--json"]).stdout;
    for (entry, line) in answer["ports"].as_array().unwrap().iter().zip(&expected) {
        assert_eq!(entry["port"].to_string(), line[0]);
        assert_eq!(entry["state"], line[1]);
        assert_eq!(entry["name"], line[2].replace('-', ""));
        assert_eq!(entry.get("by").is_none(), line[1] == "missing");
        // Who is there has the same fields as in a list.
        let rows = rows_on(entry["port"].as_u64().unwrap() as u16, &list);
        for key in ["pid", "process", "framework", "project", "project_root"] {
            let listed = rows.first().and_then(|row| row.get(key));
            assert_eq!(entry["by"].get(key), listed, "{key} of {entry}");
        }
    }
    for output in [&output, &printed] {
        let printed = text(&output.stdout);
        assert!(!printed.contains(SECRET) && !printed.contains('\u{202e}'));
    }

    // Whose the last one is nobody can tell, and it may well be what the project needs.
    work.expect("shop", &[(own.port, "Web app"), (cache.port, "")]);
    assert_eq!(code(&work.check("shop", &[])), Some(0));
}

#[test]
fn the_nearest_settings_file_counts() {
    let _turn = turn();
    let work = Work::new();
    let own = work.serve("shop", 0);
    work.expect("shop", &[(own.port, "")]);
    work.file("shop/apps/api/README", "");
    let up = [line(own.port, ["up", "-", "Express · shop"])];
    assert_eq!(lines(&work.check("shop/apps/api", &[])), up, "from a part");

    let here = Command::new(env!("CARGO_BIN_EXE_portharbour"))
        .arg("check")
        .current_dir(work.at("shop/apps"))
        .output();
    assert_eq!(lines(&here.unwrap()), up, "without a folder");

    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(work.at("shop"), work.at("alias")).unwrap();
        for name in ["alias", "alias/apps"] {
            let output = work.check(name, &[]);
            assert_eq!(lines(&output), up, "through a link: {name}");
        }
    }

    // VS Code would show no expected ports in that folder either.
    work.settings("shop/apps", "{}");
    let output = work.check("shop/apps/api", &[]);
    assert_eq!(code(&output), Some(2));
    assert!(output.stdout.is_empty());
}

#[test]
fn without_anything_to_check_it_ends_with_2_and_says_what_to_do() {
    let work = Work::new();
    let setting = r#""harbour.expectedPorts": {"3000": "Web app"}"#;
    let settings = |rest: &str| format!("{{{setting}{rest}");
    let filler = "x".repeat(1 << 20);
    work.settings("large", settings(&format!(r#", "a": "{filler}"}}"#)));
    work.settings("cut", settings(""));
    work.settings(
        "latin",
        [settings(", ").as_bytes(), b"\"caf\xe9\": 1}"].concat(),
    );
    work.settings("other", r#"{"editor.tabSize": 2}"#);
    work.settings("empty", r#"{"harbour.expectedPorts": {}}"#);
    work.settings("blank", "// Nothing yet\n");
    work.settings("wrong", r#"{"harbour.expectedPorts": {"web": "Web app"}}"#);
    work.settings("list", r#"{"harbour.expectedPorts": [3000]}"#);
    work.file("nothing/README", "");
    work.file("folder/.vscode/settings.json/README", "");
    let mut cases = vec![
        ("large", ["cannot read", "512 KB"]),
        ("cut", ["JSON", "VS Code"]),
        ("latin", ["cannot read", "UTF-8"]),
        ("folder", ["cannot read", "not a file"]),
        ("other", ["expects no port", SUGGEST]),
        ("empty", ["expects no port", SUGGEST]),
        ("blank", ["expects no port", SUGGEST]),
        ("wrong", ["expects no port", "\"web\" is not a port"]),
        ("list", ["expects no port", "{\"3000\": \"Web app\"}"]),
        ("nothing", [".vscode/settings.json", SUGGEST]),
        ("gone", ["cannot open", "gone"]),
        ("nothing/README", ["README", "not a folder"]),
    ];
    if cfg!(unix) {
        work.file("pipe/.vscode/README", "");
        let mut pipe = Command::new("mkfifo");
        pipe.arg(work.at("pipe/.vscode/settings.json"));
        assert!(pipe.status().unwrap().success());
        cases.push(("pipe", ["cannot read", "not a file"]));
    }
    for (name, words) in cases {
        for more in [&[][..], &["--json"], &["--wait"]] {
            let output = work.check(name, more);
            let said = text(&output.stderr);
            assert_eq!(code(&output), Some(2), "{name}: {said}");
            assert!(output.stdout.is_empty(), "{name}");
            for word in words {
                assert!(said.contains(word), "{word} in {said}");
            }
        }
    }
}

#[test]
fn a_wrong_entry_is_named_once_and_the_others_stay_in_force() {
    let _turn = turn();
    let work = Work::new();
    let port = free_port();
    let name = "Web\u{1b}[2J\u{202e}app";
    let ports = json!({ port.to_string(): name, "\u{1b}[31m80": "x", "3000": 5 });
    let settings = json!({ "harbour.expectedPorts": ports });
    work.settings("shop", settings.to_string());
    let faults = ["the name of 3000 is not text", "\"[31m80\" is not a port"];

    let output = work.check("shop", &["--wait", "--timeout", "0.7"]);
    assert_eq!(code(&output), Some(1));
    let missing = [line(port, ["missing", "Web [2J app", "-"])];
    assert_eq!(lines(&output), missing);
    let said = text(&output.stderr);
    for fault in faults {
        assert_eq!(said.matches(fault).count(), 1, "{said}");
    }
    assert!(said.contains("harbour.expectedPorts"), "{said}");
    assert!(!said.contains('\u{1b}'), "{said}");

    let output = work.check("shop", &["--json"]);
    assert_eq!(answer(&output)["left_out"], json!(faults));
    assert_eq!(answer(&output)["ports"][0]["name"], "Web [2J app");
    assert!(output.stderr.is_empty(), "the answer tells it already");
}

#[test]
fn waiting_ends_as_soon_as_no_port_is_missing() {
    let _turn = turn();
    let work = Work::new();
    let port = free_port();
    work.expect("shop", &[(port, "Web app")]);

    let output = work.check("shop", &["--wait", "--timeout", "0.6", "--json"]);
    assert_eq!(code(&output), Some(1));
    let late = answer(&output);
    assert_eq!(late["timed_out"], true);
    assert_eq!(late["ports"][0]["state"], "missing");
    assert!(late["waited_ms"].as_u64() >= Some(600), "{late}");
    let unasked = answer(&work.check("shop", &["--json"]));
    assert_eq!(unasked["timed_out"], false, "there was no time to be over");

    let folder = work.at("shop");
    let waiting = start(&["check", folder.to_str().unwrap(), "--wait"]);
    sleep(Duration::from_millis(800));
    let mut own = work.serve("shop", port);
    let output = waiting.wait_with_output().unwrap();
    assert_eq!(code(&output), Some(0));
    let up = [line(port, ["up", "Web app", "Express · shop"])];
    assert_eq!(lines(&output), up);
    assert!(output.stderr.is_empty(), "{}", text(&output.stderr));
    assert!(own.is_running(), "looking leaves a server alone");

    // Nobody frees a port that is taken, however long this waits.
    work.expect("blog", &[(port, "")]);
    let output = work.check("blog", &["--wait", "--timeout", "60", "--json"]);
    assert_eq!(code(&output), Some(1));
    let taken = answer(&output);
    assert_eq!(taken["ports"][0]["state"], "taken");
    assert_eq!(taken["ports"][0]["by"]["pid"], own.pid());
    assert_eq!(taken["timed_out"], false);
}

#[test]
fn a_file_or_a_reader_that_leaves_changes_nothing() {
    let _turn = turn();
    let work = Work::new();
    let own = work.serve("shop", 0);
    let folder = work.at("shop");
    let command = ["check", folder.to_str().unwrap(), "--json"];
    for (ports, expected) in [
        (vec![(own.port, "")], 0),
        (vec![(own.port, ""), (free_port(), "")], 1),
    ] {
        work.expect("shop", &ports);
        for args in [&command[..], &command[..2]] {
            let mut leaving = start(args);
            drop((leaving.stdout.take(), leaving.stderr.take()));
            assert_eq!(leaving.wait().unwrap().code(), Some(expected), "{args:?}");
        }
        let written = Command::new(env!("CARGO_BIN_EXE_portharbour"))
            .args(&command[..2])
            .stdout(fs::File::create(work.at("answer")).unwrap())
            .status();
        assert_eq!(written.unwrap().code(), Some(expected));
        let answer = fs::read_to_string(work.at("answer")).unwrap();
        assert!(!answer.contains('\u{1b}'), "{answer}");
        assert_eq!(answer.lines().count(), ports.len(), "{answer}");
    }
}
