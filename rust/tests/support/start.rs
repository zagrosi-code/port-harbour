//! The built scanner while it runs.

use std::process::{Child, Command, Stdio};

pub fn start(args: &[&str]) -> Child {
    Command::new(env!("CARGO_BIN_EXE_portharbour"))
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap()
}
