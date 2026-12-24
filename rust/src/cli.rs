//! Command line.

use clap::Parser;

#[derive(Parser, Debug)]
#[command(
    name = "portharbour",
    version,
    about = "Live retro port visualiser",
    long_about = "Terminal port visualiser with neon retro styling. Shows which processes own which ports, with live stats, sparkline, top processes, filter, sort, and process kill."
)]
pub struct Cli {
    /// Refresh interval in milliseconds.
    #[arg(long, default_value_t = 1000)]
    pub interval: u64,

    /// Show all sockets (not just LISTEN) by default.
    #[arg(long)]
    pub all: bool,

    /// Hide retro banner on start.
    #[arg(long)]
    pub no_banner: bool,

    /// Hide stats panel on start.
    #[arg(long)]
    pub no_stats: bool,

    /// Emit a single JSON snapshot to stdout and exit. No TUI.
    #[arg(long)]
    pub once: bool,

    /// Stream JSON snapshots (one per line, NDJSON) to stdout. No TUI.
    /// Intended for the VS Code extension and other host apps.
    #[arg(long)]
    pub stream: bool,
}
