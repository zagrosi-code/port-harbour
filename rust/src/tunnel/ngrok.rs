//! The tunnels of ngrok.

use super::address::server;
use super::line::Line;
use super::{Server, Tunnel};
use crate::program::port;

/// `ngrok http 3000`. `start` and `service` read a file that says where the tunnels lead.
pub fn read(args: &[&str]) -> Option<Tunnel> {
    let line = Line::read(
        args,
        &[
            "all",
            "compression",
            "inspect",
            "none",
            "pooling-enabled",
            "upstream-tls-verify",
            "websocket-tcp-converter",
        ],
    );
    let target = match line.words[..] {
        ["http" | "tcp" | "tls", target, ..] => Some(target),
        ["http" | "tcp" | "tls" | "start" | "service", ..] => None,
        _ => return None,
    };
    // Other endpoints are for the account's own tunnels or for a cluster.
    let is_public = line.option("binding").is_none_or(|kind| kind == "public")
        && !line.option("url").is_some_and(|url| {
            let address = url.rsplit("://").next().unwrap_or_default();
            let host = address.split(['/', ':']).next().unwrap_or_default();
            host.ends_with(".internal")
        });
    let here = |port| Server { host: None, port };
    let server = |target| port(target).map(here).or_else(|| server(target));
    Some(Tunnel {
        tool: "ngrok",
        server: target.filter(|_| is_public).and_then(server),
    })
}
