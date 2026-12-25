//! Tools that forward ports, played by a program of our own: under their names, with
//! their real command lines, and without leaving this computer.

use std::env::consts::EXE_SUFFIX;
use std::path::Path;
use std::process::Command;

use super::support::scanner;
use super::support::server::{Program, Server};

/// What tools have in their arguments and nobody else may learn.
pub const TOKEN: &str = "token-7d20b6e4";
pub const HOST: &str = "db.private.invalid";

/// The tool `name` with `args`, not started yet.
pub fn tool(name: &str, args: &[&str]) -> (Program, Command) {
    let built = Path::new(env!("CARGO_BIN_EXE_portharbour")).with_file_name("examples");
    let stand_in = built.join(format!("stand-in{EXE_SUFFIX}"));
    // Cargo builds the examples for a whole test run only.
    assert!(
        stand_in.is_file(),
        "run `cargo build --example stand-in` first"
    );
    let program = Program::copy(&stand_in, name);
    let mut command = Command::new(&program.path);
    command.args(args);
    (program, command)
}

/// Starts a tool that listens on a free port of 127.0.0.1.
pub fn listening((program, command): (Program, Command)) -> Server {
    let mut server = Server::launch(program, command, 0);
    server.wait_for_port();
    server
}

/// Nothing that the scanner prints about `port`, errors included, has a secret in it.
pub fn assert_discreet(port: u16) {
    let port = port.to_string();
    let mut printed = String::new();
    for args in [
        &["--once"][..],
        &["--once", "--all"],
        &["list"],
        &["list", "--json"],
        &["find", &port],
        &["find", &port, "--json"],
        &["wait", &port, "--timeout", "0"],
        &["wait", &port, "--free", "--timeout", "0"],
        &["kill", &port],
        &["kill", &port, "--yes"],
        &["kill", &port, "--yes", "--json"],
    ] {
        let output = scanner(args);
        printed += &String::from_utf8_lossy(&output.stdout);
        printed += &String::from_utf8_lossy(&output.stderr);
    }
    assert!(printed.contains(&port), "{printed}");
    assert!(!printed.contains(TOKEN) && !printed.contains(HOST));
}
