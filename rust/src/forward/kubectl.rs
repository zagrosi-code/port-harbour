//! The ports of `kubectl port-forward`.

use super::{port, Bind, Forward, Forwards, Rule};
use crate::program::Program;

pub fn read(program: &Program) -> Option<Forwards> {
    let args = program.args();
    let is_command =
        |at: usize| args[at] == "port-forward" && !(at > 0 && takes_value(args[at - 1]));
    (program.runs("kubectl") && (0..args.len()).any(is_command)).then(|| Forwards {
        rules: program.whole_args().and_then(rules).unwrap_or_default(),
        ..Forwards::all("kubectl", None)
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

fn rules(words: &[&str]) -> Option<Vec<Rule>> {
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
    use crate::forward::sample::probe;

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
