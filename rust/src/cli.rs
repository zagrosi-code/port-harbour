//! Command line.

use std::path::PathBuf;
use std::time::Duration;

use clap::{value_parser, Parser, Subcommand};

const EXIT_CODES: &str = "\
Exit codes:
  0  done
  1  nothing found, a port missing or taken, or timed out
  2  refused, failed or wrong usage";

/// What `list` and `find` say about their column.
const MEMORY: &str = "\
MEMORY is that of the processes at the port with all that they started. What
they share counts for each of them.";

#[derive(Parser, Debug)]
#[command(
    name = "portharbour",
    version,
    about = "Live retro port visualiser",
    long_about = "Terminal port visualiser with neon retro styling. Shows which processes own which ports, with live stats, sparkline, top processes, filter, sort, and process kill. Opens the live view unless a command or an output mode is given.",
    args_conflicts_with_subcommands = true,
    after_help = format!("Commands end with a code for scripts. {EXIT_CODES}")
)]
pub struct Cli {
    #[command(subcommand)]
    pub command: Option<Command>,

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

#[derive(Subcommand, Debug)]
pub enum Command {
    /// List the ports that something listens on.
    #[command(after_help = format!("{MEMORY}\n\n{EXIT_CODES}"))]
    List {
        /// Print one JSON snapshot, as `--once` does.
        #[arg(long)]
        json: bool,
    },

    /// Find listeners by port or by text.
    ///
    /// A number finds that one port. Other text is looked for where the live
    /// view's filter looks: process, user, address, project, framework and reach. So
    /// `find network` lists what other computers can reach, unless a firewall is in
    /// the way, and whatever has this word in a name.
    #[command(after_help = format!("{MEMORY}\n\n{EXIT_CODES}"))]
    Find {
        /// A port from 1 to 65535, or any text.
        #[arg(value_name = "PORT OR TEXT", value_parser = query)]
        query: Query,

        /// Print one JSON snapshot, as `--once` does.
        #[arg(long)]
        json: bool,
    },

    /// Wait until something listens on a TCP port, or until nothing does.
    #[command(after_help = EXIT_CODES)]
    Wait {
        /// A port from 1 to 65535.
        #[arg(value_parser = value_parser!(u16).range(1..))]
        port: u16,

        /// Wait until the port is free instead.
        #[arg(long)]
        free: bool,

        /// Give up after this long. Fractions work, and 0 looks once.
        #[arg(long, value_name = "SECONDS", default_value = "30", value_parser = seconds)]
        timeout: Duration,

        /// Print the result as JSON.
        #[arg(long)]
        json: bool,
    },

    /// Tell whether the servers that a project expects are up.
    ///
    /// Reads the setting `harbour.expectedPorts` from the `.vscode/settings.json` of the
    /// folder or of the nearest one above it. Prints a line for each port: `up` if the
    /// project's own server listens there, `missing` if nobody does, `taken` if only
    /// servers of other projects do, and `unclear` if nobody can tell whose the server is,
    /// as with a container. An unclear one counts as there.
    #[command(after_help = EXIT_CODES)]
    Check {
        /// The folder of the project or one in it.
        #[arg(default_value = ".")]
        folder: PathBuf,

        /// Wait until none is missing.
        #[arg(long)]
        wait: bool,

        /// Give up after this long. Fractions work, and 0 looks once.
        #[arg(long, requires = "wait", value_name = "SECONDS", default_value = "30", value_parser = seconds)]
        timeout: Duration,

        /// Print the result as JSON.
        #[arg(long)]
        json: bool,
    },

    /// Stop the process that listens on a TCP port.
    ///
    /// Asks first. Refuses when the port has several owners, as far as the system
    /// shows them to this user, and when its owner runs a port forward or a tunnel or
    /// belongs to a container engine. Sends SIGTERM, or ends the process by force on
    /// Windows, and does not wait for the end: `wait <PORT> --free` does.
    #[command(after_help = EXIT_CODES)]
    Kill {
        /// A port from 1 to 65535.
        #[arg(value_parser = value_parser!(u16).range(1..))]
        port: u16,

        /// Do not ask. Scripts need this, because nobody can answer them.
        #[arg(long, short)]
        yes: bool,

        /// Print the result as JSON.
        #[arg(long)]
        json: bool,
    },
}

#[derive(Clone, Debug)]
pub enum Query {
    Port(u16),
    /// Lower-case and trimmed.
    Text(String),
}

fn query(text: &str) -> Result<Query, String> {
    let text = text.trim();
    if text.is_empty() {
        return Err("give a port or some text".into());
    }
    if !text.bytes().all(|c| c.is_ascii_digit()) {
        return Ok(Query::Text(text.to_lowercase()));
    }
    match text.parse() {
        Ok(port) if port > 0 => Ok(Query::Port(port)),
        _ => Err("a port is a number from 1 to 65535".into()),
    }
}

fn seconds(text: &str) -> Result<Duration, String> {
    text.parse()
        .ok()
        .and_then(|seconds| Duration::try_from_secs_f64(seconds).ok())
        .ok_or_else(|| "give a number of seconds, 0 or more".into())
}
