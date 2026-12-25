//! The tunnels of ngrok.

use super::address::target;
use super::line::Line;
use super::{Guests, Tunnel};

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
    let leads_to = match line.words[..] {
        ["http" | "tcp" | "tls", target, ..] => Some(target),
        ["http" | "tcp" | "tls" | "start" | "service", ..] => None,
        _ => return None,
    };
    // Other endpoints are for the account's own tunnels or for a cluster.
    let is_public = line
        .option(&["binding"])
        .is_none_or(|kind| kind == "public")
        && !line.option(&["url"]).is_some_and(|url| {
            let address = url.rsplit("://").next().unwrap_or_default();
            let host = address.split(['/', ':']).next().unwrap_or_default();
            host.ends_with(".internal")
        });
    let guests = if line.option(&["oauth", "oidc"]).is_some() {
        Guests::Account
    } else if line.option(&["basic-auth"]).is_some() {
        Guests::Password
    } else {
        Guests::Anybody
    };
    let leads_to = leads_to.filter(|_| is_public);
    let server = leads_to.and_then(|word| target(word, "localhost"));
    Some(Tunnel::new("ngrok", guests, server))
}
