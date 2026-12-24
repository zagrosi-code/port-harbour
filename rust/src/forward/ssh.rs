//! The local forwards of `ssh`, which also reads them from its configuration.

use super::{port, Bind, Forward, Forwards, Rule};
use crate::program::Program;

pub fn read(program: &Program) -> Option<Forwards> {
    program.runs("ssh").then(|| Forwards {
        rules: program.whole_args().and_then(rules).unwrap_or_default(),
        ..Forwards::all("ssh", None)
    })
}

fn rules(words: &[&str]) -> Option<Vec<Rule>> {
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
                        if let Some(rule) = rule(flag, value) {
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

fn rule(flag: char, value: &str) -> Option<Rule> {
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

#[cfg(test)]
mod tests {
    use crate::forward::sample::probe;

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
}
