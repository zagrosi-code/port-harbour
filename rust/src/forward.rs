//! Parse explicit local forwarding declarations without retaining command lines.

mod kubectl;
mod ssh;

use std::ffi::OsString;
use std::net::IpAddr;

use serde::Serialize;

use crate::program::{plain, unversioned};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct Forward {
    pub kind: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub target_port: Option<u16>,
}

#[derive(Clone, Copy)]
enum Bind {
    DefaultSsh,
    Loopback,
    Wildcard,
    Ip(IpAddr),
}

impl Bind {
    fn parse(word: &str) -> Option<Self> {
        match word {
            "" | "*" => Some(Self::Wildcard),
            "localhost" => Some(Self::Loopback),
            _ => word
                .trim_start_matches('[')
                .trim_end_matches(']')
                .parse()
                .ok()
                .map(Self::Ip),
        }
    }

    fn matches(self, ip: IpAddr) -> bool {
        match self {
            Self::DefaultSsh => ip.is_loopback() || ip.is_unspecified(),
            Self::Loopback => ip.is_loopback(),
            Self::Wildcard => ip.is_unspecified(),
            Self::Ip(wanted) => wanted == ip,
        }
    }
}

pub struct Rule {
    bind: Bind,
    local_port: u16,
    forward: Forward,
}

fn port(value: &str) -> Option<u16> {
    value.parse::<u16>().ok().filter(|n| *n != 0)
}

pub fn for_listener(rules: &[Rule], ip: IpAddr, port: u16) -> Option<Forward> {
    let mut matches = rules
        .iter()
        .filter(|rule| rule.local_port == port && rule.bind.matches(ip));
    let first = matches.next()?.forward;
    matches.all(|r| r.forward == first).then_some(first)
}

/// What to say of a listener that no rule explains. Every TCP listener of these
/// programs is a forward, but SSH reads its configuration too, and `kubectl` can
/// leave the choice of a port to the system.
pub fn undeclared(name: &str, argv: &[OsString]) -> Option<Forward> {
    let subcommand = |words: &[OsString]| {
        words[1] == "port-forward" && !words[0].to_str().is_some_and(kubectl::takes_value)
    };
    let kind = match unversioned(&plain(name)) {
        "ssh" => "ssh",
        "kubectl" if argv.windows(2).any(subcommand) => "kubectl",
        _ => return None,
    };
    Some(Forward {
        kind,
        target_port: None,
    })
}

pub fn parse(name: &str, argv: &[OsString]) -> Vec<Rule> {
    let name = plain(name);
    let name = unversioned(&name);
    if !matches!(name, "ssh" | "kubectl") || argv.len() > 256 {
        return Vec::new();
    }
    let Some(words): Option<Vec<_>> = argv
        .iter()
        .skip(1)
        .map(|s| s.to_str().filter(|s| s.len() <= 8192))
        .collect()
    else {
        return Vec::new();
    };
    match name {
        "ssh" => ssh::rules(&words),
        _ => kubectl::rules(&words),
    }
    .unwrap_or_default()
}

#[cfg(test)]
pub mod sample {
    use super::*;

    /// What the listener of this command line forwards.
    pub fn probe(name: &str, args: &[&str], addr: &str, port: u16) -> Option<Forward> {
        let argv = std::iter::once(name)
            .chain(args.iter().copied())
            .map(OsString::from)
            .collect::<Vec<_>>();
        for_listener(&parse(name, &argv), addr.parse().unwrap(), port)
    }
}

#[cfg(test)]
mod tests {
    use super::sample::probe;
    use super::*;

    #[test]
    fn a_forward_without_a_rule_still_has_a_kind() {
        for (command, kind) in [
            ("ssh.exe -F work prod", Some("ssh")),
            (
                "kubectl --context dev port-forward svc/web :80",
                Some("kubectl"),
            ),
            ("kubectl.1.29 port-forward svc/web :80", Some("kubectl")),
            ("kubectl proxy", None),
            ("kubectl --context port-forward proxy", None),
            ("sshd -D", None),
            ("node port-forward", None),
        ] {
            let argv: Vec<_> = command.split(' ').map(OsString::from).collect();
            let name = argv[0].to_str().unwrap();
            let expected = kind.map(|kind| Forward {
                kind,
                target_port: None,
            });
            assert_eq!(undeclared(name, &argv), expected, "{command}");
            assert!(parse(name, &argv).is_empty(), "{command}");
        }
        let args = ["port-forward", "svc/web", "9000:80"];
        let forward = probe("kubectl.1.29", &args, "127.0.0.1", 9000).unwrap();
        assert_eq!(forward.target_port, Some(80));
    }
}
