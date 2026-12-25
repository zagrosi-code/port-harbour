//! Tunnels, read from the command lines of the tools that keep them open. Of such a line,
//! which can hold tokens and host names, only a port of this computer is used.

mod address;
mod cloudflared;
mod line;
mod ngrok;

use std::net::IpAddr;

use crate::program::{plain, Program};

/// What a process does that keeps a tunnel open.
#[derive(Clone, Copy)]
pub struct Tunnel {
    pub tool: &'static str,
    /// The server that the internet can reach through it, if the arguments name one.
    server: Option<Server>,
}

#[derive(Clone, Copy, Debug, PartialEq)]
struct Server {
    /// `None` for `localhost`, which has an IPv4 and an IPv6 address.
    host: Option<IpAddr>,
    port: u16,
}

impl Tunnel {
    /// One whose arguments name no server.
    pub fn of(tool: &'static str) -> Self {
        Self { tool, server: None }
    }

    /// Whether the internet reaches a listener at this address through the tunnel. `is_own`
    /// tells whether an address is one of this computer.
    pub fn opens(self, ip: IpAddr, port: u16, is_own: impl Fn(IpAddr) -> bool) -> bool {
        self.server.is_some_and(|server| {
            server.port == port && server.answers_at(ip.to_canonical(), is_own)
        })
    }
}

impl Server {
    fn answers_at(self, ip: IpAddr, is_own: impl Fn(IpAddr) -> bool) -> bool {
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
/// shows. Linux cuts the names of processes.
pub fn is_likely(name: &str) -> bool {
    let name = plain(name);
    [
        "cloudflared",
        "ngrok",
        "autossh",
        "socat",
        "cloud-sql-proxy",
        "cloud_sql_proxy",
        "alloydb-auth-pr",
    ]
    .iter()
    .any(|tool| name.starts_with(tool))
}

pub fn read(program: &Program) -> Option<Tunnel> {
    if program.is_release_of("cloudflared") {
        cloudflared::read(program.args())
    } else if program.runs("ngrok") {
        ngrok::read(program.args())
    } else {
        // The ssh that it starts has the forwards, and ends together with it.
        program.runs("autossh").then(|| Tunnel::of("autossh"))
    }
}

#[cfg(test)]
mod tests;
