//! Servers for the tests: this test program, started again in its own process.

use std::io::{self, BufRead, BufReader, Read, Write};
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::process::{self, Child, Command, Output, Stdio};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::{env, fs};

use serde_json::Value;

const PORT: &str = "PORTHARBOUR_TEST_PORT";
/// The one test that a server process runs. It belongs in its arguments.
pub const SERVE: &str = "serve_until_stopped";

/// Lets one test run at a time. While a test starts a process, that process holds
/// copies of every socket in this one, so another test would see too many owners.
pub fn turn() -> MutexGuard<'static, ()> {
    static TURN: Mutex<()> = Mutex::new(());
    TURN.lock().unwrap_or_else(PoisonError::into_inner)
}

/// A listener on 127.0.0.1 that stops with this value.
pub struct Server {
    process: Child,
    folder: PathBuf,
    pub port: u16,
}

impl Server {
    /// Starts this program under the name of another one, on `port` or, for 0, on
    /// a free one. An absolute path among the arguments is a program that inherits
    /// the socket, where the system allows it.
    pub fn start(name: &str, port: u16, args: &[&str]) -> Self {
        static NEXT: AtomicUsize = AtomicUsize::new(0);
        let number = NEXT.fetch_add(1, Ordering::Relaxed);
        let folder = Path::new(env!("CARGO_TARGET_TMPDIR"))
            .join(format!("{name}-{}-{number}", process::id()));
        fs::create_dir_all(&folder).unwrap();
        let program = folder.join(format!("{name}{}", env::consts::EXE_SUFFIX));
        let this = env::current_exe().unwrap();
        if cfg!(target_os = "linux") {
            // Linux refuses to start a copy that another test's new process still
            // holds open.
            fs::hard_link(this, &program).unwrap();
        } else {
            // macOS can report any name of a file that has several.
            fs::copy(this, &program).unwrap();
        }
        let mut process = Command::new(program)
            .args(args)
            .env(PORT, port.to_string())
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .expect("start a server");
        let mut output = BufReader::new(process.stdout.as_mut().unwrap());
        let mut said = String::new();
        let port = loop {
            let start = said.len();
            let length = output.read_line(&mut said).unwrap();
            assert!(length > 0, "the server did not start: {said}");
            if let Some(port) = said[start..].strip_prefix("serving ") {
                break port.trim().parse().unwrap();
            }
        };
        Self {
            process,
            folder,
            port,
        }
    }

    pub fn pid(&self) -> u32 {
        self.process.id()
    }

    pub fn is_running(&mut self) -> bool {
        self.process.try_wait().unwrap().is_none()
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        // Waiting closes the server's input, which ends it.
        let _ = self.process.wait();
        let _ = fs::remove_dir_all(&self.folder);
    }
}

/// The server itself. It does nothing in an ordinary test run.
#[test]
fn serve_until_stopped() {
    let Ok(port) = env::var(PORT) else { return };
    let Ok(port) = port.parse::<u16>() else {
        // A worker holds the socket it was given until the server stops it.
        return std::thread::sleep(std::time::Duration::from_secs(60));
    };
    let listener = TcpListener::bind(("127.0.0.1", port)).unwrap();
    #[cfg(unix)]
    let worker = env::args_os()
        .skip(1)
        .find(|arg| Path::new(arg).is_absolute())
        .map(|program| {
            Command::new(program)
                .arg(SERVE)
                .env(PORT, "inherited")
                .stdin(std::os::fd::OwnedFd::from(listener.try_clone().unwrap()))
                .stdout(Stdio::null())
                .spawn()
                .unwrap()
        });
    let mut out = io::stdout();
    writeln!(out, "\nserving {}", listener.local_addr().unwrap().port()).unwrap();
    out.flush().unwrap();
    io::stdin().read_to_end(&mut Vec::new()).unwrap();
    #[cfg(unix)]
    if let Some(mut worker) = worker {
        worker.kill().unwrap();
        worker.wait().unwrap();
    }
}

pub fn scanner(args: &[&str]) -> Output {
    Command::new(env!("CARGO_BIN_EXE_portharbour"))
        .args(args)
        .stdin(Stdio::null())
        .output()
        .expect("start the scanner")
}

/// The rows on `port` in a printed frame.
pub fn rows_on(port: u16, output: &Output) -> Vec<Value> {
    let frame: Value = serde_json::from_slice(&output.stdout).expect("one JSON frame");
    let rows = frame["conns"].as_array().unwrap().iter();
    rows.filter(|row| row["port"] == port).cloned().collect()
}
