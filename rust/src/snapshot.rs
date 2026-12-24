//! JSON snapshots for the extension and other host apps.

use std::time::{Duration, Instant};

use anyhow::Result;

use crate::cli::Cli;
use crate::scan;

pub fn run(cli: Cli) -> Result<()> {
    use std::io::{stdout, Write};
    use std::thread::sleep;

    let mut scanner = scan::Scanner::new();
    let interval = Duration::from_millis(cli.interval.max(100));
    let listening_only = !cli.all;
    let mut out = stdout().lock();

    loop {
        let started = Instant::now();
        let conns = scanner.scan(listening_only)?;
        let snapshot = serde_json::json!({
            "ts": now_unix_ms(),
            "scan_ms": started.elapsed().as_millis() as u64,
            "listening_only": listening_only,
            "conns": conns,
        });
        serde_json::to_writer(&mut out, &snapshot)?;
        writeln!(&mut out)?;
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

fn now_unix_ms() -> u128 {
    use std::time::{SystemTime, UNIX_EPOCH};
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0)
}
