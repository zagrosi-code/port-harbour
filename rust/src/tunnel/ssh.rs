//! What `ssh -R` opens.

use super::address::at;
use super::{Guests, Server, Tunnel};
use crate::program::{port, Program};
use crate::ssh::{fields, options};

/// `ssh -R 80:localhost:3000`. Who gets to the port of the other computer is known there only.
pub fn read(program: &Program) -> Option<Tunnel> {
    let options = options(program.whole_args()?)?;
    let forwards: Vec<_> = options.into_iter().filter_map(remote).collect();
    let servers = forwards.iter().filter_map(|forward| server(forward));
    (!forwards.is_empty()).then(|| Tunnel::new("ssh", Guests::Unknown, servers))
}

/// The forward that an option asks the other computer for, in the form of `-R`.
fn remote((flag, value): (char, &str)) -> Option<String> {
    match flag {
        'R' => Some(value.to_owned()),
        // `-o "RemoteForward 80 localhost:3000"`
        'o' => {
            let is_between = |c: char| c == '=' || c.is_whitespace();
            let (name, value) = value.trim_start().split_once(is_between)?;
            let is_remote = name.eq_ignore_ascii_case("RemoteForward");
            let parts = value.trim_start_matches(is_between).split_whitespace();
            is_remote.then(|| parts.collect::<Vec<_>>().join(":"))
        }
        _ => None,
    }
}

/// The server that a forward leads to. One without a host and a port of this side leads to a
/// socket file, or to wherever its user wants.
fn server(forward: &str) -> Option<Server> {
    let fields = fields(forward)?;
    let ([_, host, target] | [_, _, host, target]) = fields[..] else {
        return None;
    };
    let host = host.trim_start_matches('[').trim_end_matches(']');
    at(host, port(target)?).filter(|_| !host.is_empty())
}
