//! A scanner that prints one frame after the other.

use std::io::{BufRead, BufReader};
use std::process::{Child, ChildStdout, Command, Stdio};
use std::time::{SystemTime, UNIX_EPOCH};

use serde_json::Value;

pub struct Stream {
    scanner: Child,
    output: BufReader<ChildStdout>,
}

impl Stream {
    pub fn start() -> Self {
        let mut scanner = Command::new(env!("CARGO_BIN_EXE_portharbour"))
            .args(["--stream", "--interval", "100"])
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        let output = BufReader::new(scanner.stdout.take().unwrap());
        Self { scanner, output }
    }

    /// A frame whose scan began after this call.
    pub fn frame(&mut self) -> Vec<u8> {
        let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap();
        loop {
            let mut line = Vec::new();
            self.output.read_until(b'\n', &mut line).unwrap();
            let frame: Value = serde_json::from_slice(&line).expect("one JSON frame");
            let [ended, took] = ["ts", "scan_ms"].map(|key| frame[key].as_u64().unwrap());
            // Both are rounded down, so the start can seem a millisecond later.
            if u128::from(ended - took) > now.as_millis() + 1 {
                return line;
            }
        }
    }
}

impl Drop for Stream {
    fn drop(&mut self) {
        let _ = self.scanner.kill();
        let _ = self.scanner.wait();
    }
}
