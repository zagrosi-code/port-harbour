//! Tunnels, read from the command lines of the tools that keep them open. Of such a line,
//! which can hold tokens and host names, only the ports of this computer are used, and
//! whether it asks guests for something.

mod address;
mod bore;
mod cloudflared;
mod devtunnel;
mod line;
mod localtunnel;
mod ngrok;
mod ssh;
mod tailscale;
mod zrok;

use std::net::IpAddr;

use serde::ser::SerializeMap;
use serde::Serializer;

use crate::program::{plain, unversioned, Program};

/// Who gets in through a tunnel, as far as the arguments of its tool say. From the most to
/// the fewest.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Guests {
    Anybody,
    /// The arguments do not say it.
    Unknown,
    /// Whoever has the one that the tunnel asks for.
    Password,
    Token,
    Account,
}

impl Guests {
    /// The word of the scanner's JSON, which has none for anybody.
    pub fn word(self) -> Option<&'static str> {
        match self {
            Self::Anybody => None,
            Self::Unknown => Some("unknown"),
            Self::Password => Some("password"),
            Self::Token => Some("token"),
            Self::Account => Some("account"),
        }
    }
}

/// What a tunnel does to a listener. The least of several is the one that lets the most in.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct Opening {
    pub guests: Guests,
    pub tool: &'static str,
}

/// Writes the tool of a tunnel as `internet` if anybody gets in, which is all that extensions
/// up to 0.4.0 know. For any other, `opened_to` tells what `opened_by` asks for. ngrok is
/// `internet` in any case: they knew it before, and would call the port local without it.
pub fn on_the_wire<S: Serializer>(
    opening: &Option<Opening>,
    serializer: S,
) -> Result<S::Ok, S::Error> {
    let mut fields = serializer.serialize_map(None)?;
    if let Some(Opening { guests, tool }) = opening {
        let word = guests.word();
        let is_known = word.is_none() || *tool == "ngrok";
        let key = if is_known { "internet" } else { "opened_by" };
        fields.serialize_entry(key, tool)?;
        if let Some(word) = word {
            fields.serialize_entry("opened_to", word)?;
        }
    }
    fields.end()
}

/// What a process does that keeps a tunnel open.
pub struct Tunnel {
    pub tool: &'static str,
    guests: Guests,
    /// The servers of this computer that the arguments name.
    servers: Vec<Server>,
}

#[derive(Clone, Copy)]
struct Server {
    /// `None` for `localhost`, which has an IPv4 and an IPv6 address.
    host: Option<IpAddr>,
    port: u16,
}

impl Tunnel {
    /// One whose arguments say nothing else.
    pub fn of(tool: &'static str) -> Self {
        Self::new(tool, Guests::Unknown, None)
    }

    fn new(tool: &'static str, guests: Guests, to: impl IntoIterator<Item = Server>) -> Self {
        Self {
            tool,
            guests,
            servers: to.into_iter().collect(),
        }
    }

    /// What it does to a listener at this address, if it leads there. `is_own` tells whether
    /// an address is one of this computer.
    pub fn opens(&self, ip: IpAddr, port: u16, is_own: fn(IpAddr) -> bool) -> Option<Opening> {
        let leads_here =
            |server: &Server| server.port == port && server.answers_at(ip.to_canonical(), is_own);
        self.servers.iter().any(leads_here).then_some(Opening {
            guests: self.guests,
            tool: self.tool,
        })
    }
}

impl Server {
    fn answers_at(self, ip: IpAddr, is_own: fn(IpAddr) -> bool) -> bool {
        match self.host {
            None => ip.is_loopback() || ip.is_unspecified(),
            Some(host) if host == ip => true,
            // A listener for every IPv6 address can take IPv4 connections too.
            Some(host) => {
                let is_for_all = ip.is_unspecified() && (host.is_ipv4() || ip.is_ipv6());
                is_for_all && (host.is_loopback() || is_own(host))
            }
        }
    }
}

/// Whether a process of this name may keep a tunnel or a forward that no listener of its own
/// shows. Linux cuts the names of processes, and calls Node by that of its main thread.
pub fn is_likely(name: &str) -> bool {
    let name = plain(name);
    let starts = [
        "cloudflared",
        "ngrok",
        "autossh",
        "socat",
        "cloud-sql-proxy",
        "cloud_sql_proxy",
        "alloydb-auth-pr",
    ];
    let whole = [
        "bore",
        "bun",
        "devtunnel",
        "mainthread",
        "node",
        "nodejs",
        "zrok",
    ];
    is_quiet(&name)
        || starts.iter().any(|tool| name.starts_with(tool))
        || whole.contains(&unversioned(&name))
}

/// Whether a process of this name may keep a tunnel without a socket of its own: the service
/// of Tailscale or an ssh that runs already does the work.
pub fn is_quiet(name: &str) -> bool {
    ["ssh", "tailscale"].contains(&&*plain(name))
}

pub fn read(program: &Program) -> Option<Tunnel> {
    let args = program.args();
    if program.is_release_of("cloudflared") {
        cloudflared::read(args)
    } else if program.runs("ngrok") {
        ngrok::read(args)
    } else if program.runs("bore") {
        bore::read(args)
    } else if program.runs("zrok") {
        zrok::read(args)
    } else if program.runs("devtunnel") {
        devtunnel::read(args)
    } else if program.runs("tailscale") {
        tailscale::read(args)
    } else if program.runs("ssh") {
        ssh::read(program)
    } else if program.runs("autossh") {
        // The ssh that it starts has the forwards, and ends together with it.
        Some(Tunnel::of("autossh"))
    } else {
        localtunnel::read(program)
    }
}

#[cfg(test)]
mod tests;
