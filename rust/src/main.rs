//! portharbour: retro pixel-art terminal port visualiser.

mod activity;
mod app;
mod cli;
mod commands;
mod conn;
mod desktop;
mod detect;
mod expected;
mod filter;
mod forward;
mod keys;
mod load;
mod pages;
mod processes;
mod program;
#[cfg(test)]
mod random;
mod reach;
mod scan;
mod scans;
#[cfg(test)]
#[path = "../tests/support/server.rs"]
mod server;
mod services;
mod snapshot;
mod sockets;
mod ssh;
mod terminal;
mod terminate;
mod tunnel;
mod ui;
mod units;

use std::process::ExitCode;

use anyhow::Result;
use clap::Parser;

fn main() -> Result<ExitCode> {
    let mut cli = cli::Cli::parse();
    if let Some(command) = cli.command.take() {
        return Ok(commands::run(command));
    }
    if cli.once || cli.stream {
        snapshot::run(cli)?;
    } else {
        terminal::run(cli)?;
    }
    Ok(ExitCode::SUCCESS)
}
