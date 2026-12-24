//! Commands that run once and answer scripts with an exit code.

mod kill;
mod listing;
mod wait;

use std::io::{self, stderr, stdout, Write};
use std::process::ExitCode;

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
        Command::Kill { port, yes, json } => kill::run(port, yes, json),
    };
    let outcome = result.unwrap_or_else(|error| {
        complain(&format!("{error:#}"));
        Outcome::Refused
    });
    ExitCode::from(outcome as u8)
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
