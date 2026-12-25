//! Microsoft's dev tunnels.

use super::address::at;
use super::line::Line;
use super::{Guests, Tunnel};
use crate::program::port;

const PORTS: [&str; 2] = ["p", "port-numbers"];

/// `devtunnel host -p 3000 5000`. Only its owner gets into a new tunnel, unless the
/// arguments say otherwise.
pub fn read(args: &[&str]) -> Option<Tunnel> {
    let switches = ["a", "allow-anonymous", "h", "help", "v", "verbose"];
    let line = Line::with_letters(args, &switches, &PORTS);
    let ["host", names @ ..] = &line.words[..] else {
        return None;
    };
    // One that was made before has settings of its own. An option that is not known may have
    // taken its name along.
    let known = [&switches[..], &PORTS, &["expiration", "protocol"]].concat();
    let is_new = names.is_empty() && line.options.iter().all(|(name, _)| known.contains(name));
    let guests = if line.is_on(&["a", "allow-anonymous"]) {
        Guests::Anybody
    } else if is_new {
        Guests::Account
    } else {
        Guests::Unknown
    };
    let ports = line.all(&PORTS).into_iter().filter_map(port);
    let servers = ports.filter_map(|port| at("localhost", port));
    Some(Tunnel::new("devtunnel", guests, servers))
}
