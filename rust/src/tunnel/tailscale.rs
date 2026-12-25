//! What Tailscale opens for as long as its command runs.

use super::address::target;
use super::line::Line;
use super::{Guests, Tunnel};

/// `tailscale funnel 3000`, for everybody, or `tailscale serve 3000`, for whoever is in the
/// same network of Tailscale, which takes an account.
pub fn read(args: &[&str]) -> Option<Tunnel> {
    let line = Line::read(args, &["bg", "tun", "yes"]);
    let (guests, rest) = match line.words[..] {
        ["funnel", ref rest @ ..] => (Guests::Anybody, rest),
        ["serve", ref rest @ ..] => (Guests::Account, rest),
        _ => return None,
    };
    // These end at once, some of them after telling the service of Tailscale to go on alone.
    let is_done = matches!(rest, ["off" | "reset" | "status"] | [_, _, ..])
        || line.is_on(&["bg"])
        || line.option(&["service"]).is_some();
    if is_done {
        return None;
    }
    let server = rest.first().and_then(|word| target(word, "127.0.0.1"));
    Some(Tunnel::new("tailscale", guests, server))
}
