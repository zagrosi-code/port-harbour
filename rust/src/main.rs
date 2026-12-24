//! portharbour: retro pixel-art terminal port visualiser.

mod activity;
mod app;
mod cli;
mod detect;
mod filter;
mod forward;
mod keys;
mod scan;
mod snapshot;
mod terminal;
mod terminate;
mod ui;

use anyhow::Result;
use clap::Parser;

fn main() -> Result<()> {
    let cli = cli::Cli::parse();
    if cli.once || cli.stream {
        snapshot::run(cli)
    } else {
        terminal::run(cli)
    }
}
