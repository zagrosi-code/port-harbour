//! The tunnels of bore.

use super::address::at;
use super::line::Line;
use super::{Guests, Tunnel};
use crate::program::port;

/// `bore local 3000 --to bore.pub`. What is missing can be in the environment.
pub fn read(args: &[&str]) -> Option<Tunnel> {
    let line = Line::with_letters(args, &[], &[]);
    let ["local", rest @ ..] = &line.words[..] else {
        return None;
    };
    let host = line.option(&["l", "local-host"]).unwrap_or("localhost");
    let port = rest.first().and_then(|word| port(word));
    let server = port.and_then(|port| at(host, port));
    // Whoever runs another server decides who gets in there. A secret is between that server
    // and this tool, and nobody is asked for it.
    let to = line.option(&["t", "to"]).unwrap_or_default();
    let is_public = to.eq_ignore_ascii_case("bore.pub");
    let guests = if is_public {
        Guests::Anybody
    } else {
        Guests::Unknown
    };
    Some(Tunnel::new("bore", guests, server))
}
