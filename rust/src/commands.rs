//! Commands that run once and answer scripts with an exit code.

mod check;
mod kill;
mod listing;
mod wait;

use std::io::{self, stderr, stdout, Write};
use std::process::ExitCode;
use std::thread::sleep;
use std::time::{Duration, Instant};

use anyhow::Result;

use crate::cli::Command;

/// How a command ended. `EXIT_CODES` in the help says the same.
#[derive(Clone, Copy)]
enum Outcome {
    Done = 0,
    Nothing = 1,
    Refused = 2,
}

pub fn run(command: Command) -> ExitCode {
    let result = match command {
        Command::List { json } => listing::run(None, json),
        Command::Find { query, json } => listing::run(Some(&query), json),
        Command::Wait {
            port,
            free,
            timeout,
            json,
        } => wait::run(port, free, timeout, json),
        Command::Check {
            folder,
            wait,
            timeout,
            json,
        } => check::run(&folder, wait.then_some(timeout), json),
        Command::Kill { port, yes, json } => kill::run(port, yes, json),
    };
    let outcome = result.unwrap_or_else(|error| {
        complain(&format!("{error:#}"));
        Outcome::Refused
    });
    ExitCode::from(outcome as u8)
}

/// Looks until there is what somebody waits for or until the time is over, and once at
/// least. `look` returns what it found and whether that is it. The last find comes back,
/// and whether the time was over.
fn keep_looking<T>(
    timeout: Duration,
    pause: Duration,
    mut look: impl FnMut() -> Result<(T, bool)>,
) -> Result<(T, bool)> {
    let started = Instant::now();
    loop {
        let (found, is_done) = look()?;
        let left = timeout.saturating_sub(started.elapsed());
        if is_done || left.is_zero() {
            return Ok((found, !is_done));
        }
        sleep(left.min(pause));
    }
}

/// Makes all cells of a column equally wide.
fn align<const N: usize>(rows: &mut [[String; N]]) {
    for column in 0..N {
        let widths = rows.iter().map(|row| row[column].chars().count());
        let width = widths.max().unwrap_or(0);
        for row in rows.iter_mut() {
            row[column] = format!("{:<width$}", row[column]);
        }
    }
}

/// One line for each row.
fn join<const N: usize>(rows: &[[String; N]]) -> String {
    let lines = rows.iter().map(|row| row.join("  ").trim_end().to_owned());
    lines.collect::<Vec<_>>().join("\n")
}

/// Prints a result to stdout.
fn say(text: &str) -> io::Result<()> {
    match writeln!(stdout(), "{text}") {
        // A reader such as `head` may stop once it has seen enough.
        Err(error) if error.kind() == io::ErrorKind::BrokenPipe => Ok(()),
        result => result,
    }
}

/// Explains on stderr why there is no result.
fn complain(message: &str) {
    // Without a reader, the exit code has to say it alone.
    let _ = writeln!(stderr(), "portharbour: {}", printable(message));
}

/// Text from other programs may hold codes that would drive the terminal.
fn printable(text: &str) -> String {
    text.replace(char::is_control, "\u{fffd}")
}
