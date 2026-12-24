//! A listener whose process the system hides, as it does with those of other users.
#![cfg(target_os = "linux")]

mod support;

use std::fs::{self, Permissions};
use std::os::unix::fs::PermissionsExt;
use std::process::Command;

use serde_json::Value;
use support::server::{turn, Program, Server, SERVE};
use support::{rows_on, scanner};

#[test]
fn a_socket_without_a_known_process_has_a_number() {
    let _turn = turn();
    let seen = Server::start("node", 0, &[SERVE]);
    // Linux hides the process of a program that its user may start but not read. This
    // program has to stay readable, so a copy takes the place of the link to it.
    let program = Program::named("node");
    fs::remove_file(&program.path).unwrap();
    fs::copy(std::env::current_exe().unwrap(), &program.path).unwrap();
    fs::set_permissions(&program.path, Permissions::from_mode(0o111)).unwrap();
    let mut command = Command::new(&program.path);
    command.arg(SERVE);
    let mut hidden = Server::launch(program, command, 0);
    hidden.wait_for_port();

    let frame = scanner(&["--once"]).stdout;
    let row = |port| rows_on(port, &frame).remove(0);
    let (known, unknown) = (row(seen.port), row(hidden.port));
    assert_eq!(known["pid"], seen.pid());
    assert_eq!(known.get("inode"), None);
    assert_eq!(unknown["pid"], Value::Null, "root would see it");
    assert!(unknown["inode"].as_u64() > Some(0), "{unknown}");
    assert!(hidden.is_running());
}
