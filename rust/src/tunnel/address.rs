//! Which server of this computer an address names.

use std::net::{Ipv4Addr, Ipv6Addr};

use super::Server;
use crate::program::port;

/// The server at `localhost:3000` or `https://[::1]`, if it has an address and not a name,
/// which could be anywhere.
pub fn server(url: &str) -> Option<Server> {
    let (scheme, rest) = url.split_once("://").unwrap_or(("http", url));
    let authority = rest.split(['/', '?', '#']).next()?;
    let address = authority.rsplit('@').next()?;
    let (host, given) = match address.strip_prefix('[') {
        Some(rest) => {
            let (host, port) = rest.split_once(']')?;
            (host, port.strip_prefix(':'))
        }
        None => match address.split_once(':') {
            Some((host, port)) => (host, Some(port)),
            None => (address, None),
        },
    };
    let port = match (given, scheme) {
        (Some(given), _) => port(given)?,
        (None, "http") => 80,
        (None, "https") => 443,
        (None, "ssh") => 22,
        (None, "rdp") => 3389,
        (None, "smb") => 445,
        _ => return None,
    };
    let host = match host.to_ascii_lowercase().as_str() {
        "" | "localhost" => None,
        // Whoever connects to these reaches this computer.
        "0.0.0.0" => Some(Ipv4Addr::LOCALHOST.into()),
        "::" => Some(Ipv6Addr::LOCALHOST.into()),
        host => Some(host.parse().ok()?),
    };
    Some(Server { host, port })
}
