//! Which server of this computer an address names.

use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};

use super::Server;
use crate::program::port;

/// The server that `word` names: by its port alone, which the tool then looks for at `host`,
/// or by its address.
pub fn target(word: &str, host: &str) -> Option<Server> {
    match port(word) {
        Some(port) => at(host, port),
        None => server(word),
    }
}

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
            // A path has neither.
            None if address.is_empty() => return None,
            None => (address, None),
        },
    };
    let port = match (given, scheme) {
        (Some(given), _) => port(given)?,
        (None, "http") => 80,
        (None, "https" | "https+insecure") => 443,
        (None, "ssh") => 22,
        (None, "rdp") => 3389,
        (None, "smb") => 445,
        _ => return None,
    };
    at(host, port)
}

/// The server at a host, which is without brackets.
pub fn at(host: &str, port: u16) -> Option<Server> {
    let host = match host.to_ascii_lowercase().as_str() {
        "" | "localhost" => None,
        // Whoever connects to these reaches this computer.
        "0.0.0.0" => Some(Ipv4Addr::LOCALHOST.into()),
        "::" => Some(Ipv6Addr::LOCALHOST.into()),
        host => Some(host.parse::<IpAddr>().ok()?.to_canonical()),
    };
    Some(Server { host, port })
}
