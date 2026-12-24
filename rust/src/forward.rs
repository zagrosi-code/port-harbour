//! Parse explicit local forwarding declarations without retaining command lines.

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
        words[1] == "port-forward" && !words[0].to_str().is_some_and(takes_value)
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
        "ssh" => ssh(&words),
        _ => kubectl(&words),
    }
    .unwrap_or_default()
}

fn ssh(words: &[&str]) -> Option<Vec<Rule>> {
    let mut args = words.iter().copied();
    let mut rules = Vec::new();
    let mut saw_host = false;
    while let Some(arg) = args.next() {
        if arg == "--" {
            break;
        }
        let Some(flags) = arg.strip_prefix('-') else {
            if saw_host {
                break;
            } // Remaining words are the remote command.
            saw_host = true;
            continue;
        };
        for (i, flag) in flags.char_indices() {
            match flag {
                'L' | 'D' | 'B' | 'b' | 'c' | 'E' | 'e' | 'F' | 'I' | 'i' | 'J' | 'l' | 'm'
                | 'O' | 'o' | 'P' | 'p' | 'Q' | 'R' | 'S' | 'W' | 'w' => {
                    let rest = &flags[i + 1..];
                    let value = if rest.is_empty() { args.next()? } else { rest };
                    if matches!(flag, 'L' | 'D') {
                        if let Some(rule) = ssh_rule(flag, value) {
                            rules.push(rule);
                        }
                    }
                    break;
                }
                c if "1246ACGKMNTVXYZafgknqstvxy".contains(c) => (),
                _ => return None,
            }
        }
    }
    Some(rules)
}

fn ssh_rule(flag: char, value: &str) -> Option<Rule> {
    // A colon inside a bracketed IPv6 address is part of that address.
    let mut bracket = false;
    let fields: Vec<_> = value
        .split(|c| match c {
            '[' => {
                bracket = true;
                false
            }
            ']' => {
                bracket = false;
                false
            }
            ':' => !bracket,
            _ => false,
        })
        .collect();
    if bracket {
        return None;
    }
    let (bind, local, kind, target_port) = match (flag, fields.as_slice()) {
        ('D', [local]) => (Bind::DefaultSsh, local, "socks", None),
        ('D', [bind, local]) => (Bind::parse(bind)?, local, "socks", None),
        ('L', [local, host, target]) if !host.is_empty() && !target.starts_with('/') => {
            (Bind::DefaultSsh, local, "ssh", Some(port(target)?))
        }
        ('L', [bind, local, host, target]) if !host.is_empty() => {
            (Bind::parse(bind)?, local, "ssh", Some(port(target)?))
        }
        // TCP local endpoint forwarding to a remote Unix socket. Its path is private.
        ('L', [local, path]) if path.starts_with('/') => (Bind::DefaultSsh, local, "ssh", None),
        ('L', [bind, local, path]) if path.starts_with('/') => {
            (Bind::parse(bind)?, local, "ssh", None)
        }
        _ => return None,
    };
    Some(Rule {
        bind,
        local_port: port(local)?,
        forward: Forward { kind, target_port },
    })
}

/// A global option of `kubectl` whose operand can look like a subcommand or a port.
fn takes_value(option: &str) -> bool {
    matches!(
        option,
        "-n" | "--namespace"
            | "--context"
            | "--cluster"
            | "--kubeconfig"
            | "--user"
            | "--token"
            | "--as"
            | "--as-group"
            | "--server"
            | "-s"
            | "--cache-dir"
            | "--request-timeout"
            | "--certificate-authority"
            | "--client-key"
            | "--client-certificate"
            | "--pod-running-timeout"
            | "--v"
            | "-v"
    )
}

fn kubectl(words: &[&str]) -> Option<Vec<Rule>> {
    let mut args = words.iter().copied();
    let mut positional = Vec::new();
    let mut binds = Vec::new();
    while let Some(arg) = args.next() {
        if arg == "--" {
            positional.extend(args);
            break;
        }
        if !arg.starts_with('-') {
            positional.push(arg);
            continue;
        }
        let (flag, value) = arg
            .split_once('=')
            .map_or((arg, None), |(k, v)| (k, Some(v)));
        match flag {
            "--address" => {
                let value = value.or_else(|| args.next())?;
                for addr in value.split(',') {
                    if binds.len() == 16 {
                        return None;
                    }
                    binds.push(Bind::parse(addr)?);
                }
            }
            option if takes_value(option) => {
                value.or_else(|| args.next())?;
            }
            "--insecure-skip-tls-verify" | "--disable-compression" => (),
            _ => return None,
        }
    }
    let ["port-forward", _resource, ports @ ..] = positional.as_slice() else {
        return None;
    };
    if binds.is_empty() {
        binds.push(Bind::Loopback);
    }
    let mut rules = Vec::new();
    for spec in ports {
        let (local, target) = spec.split_once(':').unwrap_or((spec, spec));
        let Some(local_port) = port(local) else {
            continue;
        }; // Random local port or unresolved name.
        let target_port = port(target);
        if target_port.is_none()
            && !(target.bytes().any(|c| c.is_ascii_lowercase())
                && target
                    .bytes()
                    .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-'))
        {
            continue;
        }
        if rules.len() + binds.len() > 256 {
            return None;
        }
        rules.extend(binds.iter().map(|&bind| Rule {
            bind,
            local_port,
            forward: Forward {
                kind: "kubectl",
                target_port,
            },
        }));
    }
    Some(rules)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn probe(name: &str, args: &[&str], addr: &str, port: u16) -> Option<Forward> {
        let argv = std::iter::once(name)
            .chain(args.iter().copied())
            .map(OsString::from)
            .collect::<Vec<_>>();
        for_listener(&parse(name, &argv), addr.parse().unwrap(), port)
    }

    #[test]
    fn ssh_matches_each_local_endpoint_and_hides_private_operands() {
        let args = [
            "-i",
            "secret-key",
            "-NL",
            "[::1]:9000:[2001:db8::9]:3000",
            "-L127.0.0.1:9000:other.internal:4000",
            "-D37700",
            "secret-user@secret-host",
        ];
        for (addr, port, result) in [
            ("::1", 9000, Some(("ssh", Some(3000)))),
            ("127.0.0.1", 9000, Some(("ssh", Some(4000)))),
            ("127.0.0.1", 37700, Some(("socks", None))),
            ("::1", 37701, None),
            ("0.0.0.0", 9000, None),
        ] {
            let found = probe("SSH.EXE", &args, addr, port);
            assert_eq!(found.map(|f| (f.kind, f.target_port)), result);
            if let Some(f) = found {
                let json = serde_json::to_value(f).unwrap();
                let expected = if let Some(port) = f.target_port {
                    serde_json::json!({"kind":"ssh","target_port":port})
                } else {
                    serde_json::json!({"kind":"socks"})
                };
                assert_eq!(json, expected);
            }
        }
        assert_eq!(
            probe(
                "ssh",
                &["-L", "127.0.0.1:9000:/private/socket", "host"],
                "127.0.0.1",
                9000
            )
            .unwrap()
            .target_port,
            None
        );
    }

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

    #[test]
    fn unrelated_ssh_commands_and_reverse_forwards_are_not_listeners() {
        for args in [
            vec!["dest", "echo", "-L9000:localhost:80"],
            vec!["-R9000:localhost:80", "dest"],
            vec!["-L/private/socket:localhost:80", "dest"],
            vec!["-i", "-L9000:localhost:80", "dest"],
            vec!["-L9000:a:80", "-L9000:b:443", "dest"],
        ] {
            assert!(probe("ssh", &args, "127.0.0.1", 9000).is_none(), "{args:?}");
        }
        assert!(probe("sshd", &["-L9000:localhost:80"], "127.0.0.1", 9000).is_none());
    }

    #[test]
    fn kubectl_matches_only_explicit_ports_after_a_real_subcommand() {
        let args = [
            "--token",
            "private-value",
            "-n",
            "private-namespace",
            "port-forward",
            "--address",
            "127.0.0.1,::1",
            "service/private-name",
            "5000",
            "9000:80",
            "8443:https",
            ":8080",
        ];
        for (local, expected) in [(5000, Some(5000)), (9000, Some(80)), (8443, None)] {
            let f = probe("kubectl.exe", &args, "::1", local).unwrap();
            assert_eq!((f.kind, f.target_port), ("kubectl", expected));
        }
        assert!(probe("kubectl", &args, "0.0.0.0", 9000).is_none());
        assert!(probe("kubectl", &args, "127.0.0.1", 8080).is_none());
        assert!(probe(
            "kubectl",
            &["exec", "pod/a", "--", "port-forward", "svc/s", "9000"],
            "127.0.0.1",
            9000
        )
        .is_none());
        assert!(probe(
            "kubectl",
            &["--context", "port-forward", "logs", "pod/a", "9000"],
            "127.0.0.1",
            9000
        )
        .is_none());
        assert!(probe(
            "kubectl",
            &["port-forward", "svc/a", "0:80"],
            "127.0.0.1",
            36542
        )
        .is_none());
    }
}
