//! What the tests of the built program share.

pub mod server;

use std::process::{Command, Output, Stdio};

use serde_json::Value;

pub fn scanner(args: &[&str]) -> Output {
    Command::new(env!("CARGO_BIN_EXE_portharbour"))
        .args(args)
        .stdin(Stdio::null())
        .output()
        .expect("start the scanner")
}

/// The rows on `port` of 127.0.0.1 in a printed frame. Other programs can use the
/// same number on another address.
pub fn rows_on(port: u16, frame: &[u8]) -> Vec<Value> {
    let frame: Value = serde_json::from_slice(frame).expect("one JSON frame");
    let local = format!("127.0.0.1:{port}");
    let rows = frame["conns"].as_array().unwrap().iter();
    rows.filter(|row| row["local"] == local).cloned().collect()
}
