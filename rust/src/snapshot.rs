//! JSON snapshots for the extension and other host apps.

use std::fmt;
use std::io::{stdout, Write};
use std::thread::sleep;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use anyhow::Result;
use serde_json::json;

use crate::cli::Cli;
use crate::conn::Conn;
use crate::scan::Scanner;
use crate::ui::text::json_text;

/// One scan and when it was made.
pub struct Snapshot {
    /// Unix milliseconds.
    pub ts: u64,
    scan_ms: u64,
    listening_only: bool,
    pub conns: Vec<Conn>,
}

impl Snapshot {
    pub fn take(scanner: &mut Scanner, listening_only: bool) -> Result<Self> {
        let started = Instant::now();
        let conns = scanner.scan(listening_only)?;
        Ok(Self {
            ts: now_unix_ms(),
            scan_ms: started.elapsed().as_millis() as u64,
            listening_only,
            conns,
        })
    }
}

/// One line of JSON.
impl fmt::Display for Snapshot {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        let frame = json!({
            "ts": self.ts,
            "scan_ms": self.scan_ms,
            "listening_only": self.listening_only,
            "conns": self.conns,
        });
        f.write_str(&json_text(&frame))
    }
}

pub fn run(cli: Cli) -> Result<()> {
    let mut scanner = Scanner::new();
    let interval = Duration::from_millis(cli.interval.max(100));
    let mut out = stdout().lock();

    loop {
        let started = Instant::now();
        let snapshot = Snapshot::take(&mut scanner, !cli.all)?;
        writeln!(out, "{snapshot}")?;
        out.flush()?;
        if cli.once {
            return Ok(());
        }
        let used = started.elapsed();
        if let Some(rest) = interval.checked_sub(used) {
            sleep(rest);
        }
    }
}

fn now_unix_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}
