//! The shares of zrok.

use super::address::target;
use super::line::Line;
use super::{Guests, Tunnel};

/// `zrok share public 3000`, for everybody, or `zrok share private 3000`, for whoever has the
/// token of the share. One that was reserved says neither.
pub fn read(args: &[&str]) -> Option<Tunnel> {
    let line = Line::with_letters(
        args,
        &[
            "basic-auth-from-stdin",
            "force-agent",
            "force-local",
            "headless",
            "help",
            "insecure",
            "open",
            "p",
            "panic",
            "subordinate",
            "v",
            "verbose",
        ],
        &[],
    );
    let has_password = line.has("basic-auth")
        || line.has("basic-auth-file")
        || line.is_on(&["basic-auth-from-stdin"]);
    let (guests, leads_to) = match line.words[..] {
        ["share", "public", ref rest @ ..] => {
            let guests = if line.has("oauth-provider") {
                Guests::Account
            } else if has_password {
                Guests::Password
            } else {
                Guests::Anybody
            };
            (guests, rest.first().copied())
        }
        ["share", "private", ref rest @ ..] => (Guests::Token, rest.first().copied()),
        ["share", "reserved", ..] => (Guests::Unknown, line.option(&["override-endpoint"])),
        _ => return None,
    };
    // The other modes serve files, or no TCP.
    let mode = line.option(&["b", "backend-mode"]).unwrap_or("proxy");
    let leads_to = leads_to.filter(|_| ["proxy", "tcpTunnel"].contains(&mode));
    let server = leads_to.and_then(|word| target(word, "127.0.0.1"));
    Some(Tunnel::new("zrok", guests, server))
}
