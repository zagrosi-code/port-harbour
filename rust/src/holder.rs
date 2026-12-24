//! A process for the tests to look at and to stop: this test program, started again.

use std::io::{stdin, BufRead, BufReader, Read};
use std::net::TcpListener;
use std::process::{Child, Command, Stdio};
use std::sync::{Mutex, MutexGuard, PoisonError};

const HOLD: &str = "PORTHARBOUR_TEST_HOLD";

/// Only one exists at a time: while a test starts a process, that process holds
/// copies of every socket in this one.
pub struct Holder {
    pub process: Child,
    _turn: MutexGuard<'static, ()>,
}

impl Holder {
    /// Runs `command` with the arguments that let this program hold a port.
    pub fn start(mut command: Command) -> Self {
        static TURN: Mutex<()> = Mutex::new(());
        let turn = TURN.lock().unwrap_or_else(PoisonError::into_inner);
        let process = command
            .args(["hold_a_port", "--nocapture"])
            .env(HOLD, "")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        Self {
            process,
            _turn: turn,
        }
    }

    /// The port that it holds, as soon as it does.
    pub fn port(&mut self) -> u16 {
        BufReader::new(self.process.stdout.as_mut().unwrap())
            .lines()
            .find_map(|line| line.unwrap().strip_prefix("port ")?.parse().ok())
            .unwrap()
    }
}

impl Drop for Holder {
    fn drop(&mut self) {
        let _ = self.process.kill();
        let _ = self.process.wait();
    }
}

/// What the process runs. It ends with its input.
#[test]
fn hold_a_port() {
    if std::env::var_os(HOLD).is_some() {
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        println!("\nport {}", listener.local_addr().unwrap().port());
        stdin().read_to_end(&mut Vec::new()).unwrap();
    }
}
