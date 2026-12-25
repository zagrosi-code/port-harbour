//! Cloudflare's tunnels.

use super::address::server;
use super::line::Line;
use super::{Guests, Tunnel};

/// What follows `cloudflared tunnel` to do something else than to run one. Any other word is
/// the name of a tunnel, after an option that is not known has taken `run` along.
const COMMANDS: [&str; 14] = [
    "cleanup",
    "create",
    "db-connect",
    "delete",
    "diag",
    "info",
    "ingress",
    "list",
    "login",
    "proxy-dns",
    "ready",
    "route",
    "token",
    "vnet",
];

/// `cloudflared tunnel --url http://localhost:3000`. Without `--url` a file or Cloudflare
/// says where the tunnel leads.
pub fn read(args: &[&str]) -> Option<Tunnel> {
    let line = Line::read(
        args,
        &[
            "bastion",
            "disable-path-normalization",
            "f",
            "force",
            "hello-world",
            "http2-origin",
            "is-autoupdated",
            "management-diagnostics",
            "match-sni-to-host",
            "no-autoupdate",
            "no-chunked-encoding",
            "no-prechecks",
            "no-tls-verify",
            "overwrite-dns",
            "post-quantum",
            "pq",
            "proxy-dns",
            "proxy-no-happy-eyeballs",
            "quic-disable-pmtu-discovery",
            "socks5",
            "ssh-server",
            "ui",
            "use-reconnect-token",
        ],
    );
    let runs = match line.words[..] {
        // An option that is not known can take `tunnel` along.
        [] | ["tunnel"] | ["tunnel", "run", ..] | ["run", ..] => true,
        ["tunnel", command, ..] if !COMMANDS.contains(&command) => false,
        _ => return None,
    };
    // With these it serves something else than the URL.
    let is_other = line.is_on(&["hello-world"]) || line.is_on(&["bastion"]);
    let url = line.option(&["url"]).filter(|_| runs && !is_other);
    let server = url.and_then(server);
    Some(Tunnel::new("cloudflared", Guests::Anybody, server))
}
