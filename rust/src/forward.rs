//! Which listeners are forwards, judged by the program that holds them. Of its command
//! line and its environment, only ports leave this module.

mod aws;
mod cloudflared;
mod google;
mod kubectl;
mod socat;
mod ssh;
mod vscode;
mod wsl;

use std::ffi::OsString;
use std::net::IpAddr;

use serde::ser::SerializeMap;
use serde::{Serialize, Serializer};

use crate::program::{port, Program};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct Forward {
    /// The tool, or how SSH forwards.
    pub kind: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub target_port: Option<u16>,
}

/// Writes a forward as `forward` or as `relay`. Extensions up to 0.3.0 drop a whole
/// frame that has another kind in `forward` than these three.
pub fn on_the_wire<S: Serializer>(
    forward: &Option<Forward>,
    serializer: S,
) -> Result<S::Ok, S::Error> {
    let mut fields = serializer.serialize_map(None)?;
    if let Some(forward) = forward {
        let is_old = matches!(forward.kind, "ssh" | "socks" | "kubectl");
        fields.serialize_entry(if is_old { "forward" } else { "relay" }, forward)?;
    }
    fields.end()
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

struct Rule {
    bind: Bind,
    local_port: u16,
    forward: Forward,
}

/// What the TCP listeners of one process forward.
#[derive(Default)]
pub struct Forwards {
    /// The listeners that the command line names.
    rules: Vec<Rule>,
    /// What every other listener is: a tool can read a file too, or leave the choice of
    /// a port to the system.
    rest: Option<Forward>,
    /// Where the tool has pages of its own, such as a health check.
    own_ports: Vec<u16>,
}

impl Forwards {
    /// For a tool that listens only to forward.
    fn all(kind: &'static str, target_port: Option<u16>) -> Self {
        Self {
            rest: Some(Forward { kind, target_port }),
            ..Self::default()
        }
    }

    /// What the listener at `ip` and `port` forwards. The command line cannot say which
    /// of several processes answers at a socket that they share.
    pub fn at(&self, ip: IpAddr, port: u16, is_shared: bool) -> Option<Forward> {
        let rest = || self.rest.filter(|_| !self.own_ports.contains(&port));
        self.named(ip, port).filter(|_| !is_shared).or_else(rest)
    }

    /// The tool, if to forward is all that its process does, also where no listener shows it:
    /// a child of socat has a connection only, and a proxy can offer files instead of ports.
    pub fn keeper(&self) -> Option<&'static str> {
        let kind = self.rest?.kind;
        ["socat", "Cloud SQL", "AlloyDB"]
            .contains(&kind)
            .then_some(kind)
    }

    fn named(&self, ip: IpAddr, port: u16) -> Option<Forward> {
        let mut matches = self
            .rules
            .iter()
            .filter(|rule| rule.local_port == port && rule.bind.matches(ip));
        let first = matches.next()?.forward;
        matches.all(|r| r.forward == first).then_some(first)
    }
}

/// Reads what `program` forwards. `environment` is asked only for a program that nothing
/// else can tell apart.
pub fn read(program: &Program, environment: impl FnOnce() -> Vec<OsString>) -> Forwards {
    let tools = [
        ssh::read,
        kubectl::read,
        socat::read,
        cloudflared::read,
        aws::read,
        google::read,
        wsl::read,
    ];
    tools
        .iter()
        .find_map(|read| read(program))
        .or_else(|| vscode::read(program, environment))
        .unwrap_or_default()
}

#[cfg(test)]
pub mod sample {
    use super::*;

    /// What the process of a command line forwards.
    pub fn forwards(name: &str, args: &[&str]) -> Forwards {
        let argv = std::iter::once(name)
            .chain(args.iter().copied())
            .map(OsString::from)
            .collect::<Vec<_>>();
        read(&Program::new(name, None, &argv, None), Vec::new)
    }

    /// What a command line says of one listener.
    pub fn probe(name: &str, args: &[&str], addr: &str, port: u16) -> Option<Forward> {
        forwards(name, args).named(addr.parse().unwrap(), port)
    }

    /// What a listener at `port` of a command line without spaces in its words forwards.
    pub fn listener(command: &str, port: u16) -> Option<(&'static str, Option<u16>)> {
        let words: Vec<_> = command.split(' ').collect();
        let forward = forwards(words[0], &words[1..]).at([127, 0, 0, 1].into(), port, false);
        forward.map(|forward| (forward.kind, forward.target_port))
    }
}

#[cfg(test)]
mod tests {
    use super::sample::{forwards, probe};
    use super::*;
    use crate::tunnel::is_likely;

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
            let words: Vec<_> = command.split(' ').collect();
            let forwards = forwards(words[0], &words[1..]);
            let expected = kind.map(|kind| Forward {
                kind,
                target_port: None,
            });
            assert_eq!(forwards.rest, expected, "{command}");
            assert!(forwards.rules.is_empty(), "{command}");
        }
        let args = ["port-forward", "svc/web", "9000:80"];
        let forward = probe("kubectl.1.29", &args, "127.0.0.1", 9000).unwrap();
        assert_eq!(forward.target_port, Some(80));

        // The words that do not fit could contradict the first one.
        let mut long = vec!["-L9000:db:5432"];
        long.extend(["-v"; 256]);
        let forwards = forwards("ssh", &long);
        assert!(forwards.rest.is_some() && forwards.rules.is_empty());
    }

    #[test]
    fn some_tools_do_nothing_but_forward() {
        for (command, keeper) in [
            (
                "socat TCP-LISTEN:8080,fork TCP:db.invalid:5432",
                Some("socat"),
            ),
            ("socat UDP-LISTEN:5353,fork UDP:192.0.2.7:53", Some("socat")),
            ("socat TCP-LISTEN:8080 EXEC:/bin/cat", None),
            (
                "cloud-sql-proxy --unix-socket /cloudsql a:b:c",
                Some("Cloud SQL"),
            ),
            ("alloydb-auth-proxy projects/a", Some("AlloyDB")),
            // These end by themselves.
            ("cloud-sql-proxy wait --max 30s", None),
            ("alloydb-auth-proxy shutdown", None),
            // It may be somebody's shell.
            ("ssh -L 8080:localhost:80 host.example", None),
            ("session-manager-plugin", None),
            ("node server.js", None),
        ] {
            let words: Vec<_> = command.split(' ').collect();
            assert_eq!(
                forwards(words[0], &words[1..]).keeper(),
                keeper,
                "{command}"
            );
            // Linux cuts the name.
            let name = &words[0][..words[0].len().min(15)];
            assert!(keeper.is_none() || is_likely(name), "{name}");
        }
    }

    #[test]
    fn a_shared_socket_has_the_kind_of_its_tool_but_not_a_target() {
        let forwards = forwards("ssh", &["-L9000:db:5432", "host"]);
        let at = |is_shared| forwards.at([127, 0, 0, 1].into(), 9000, is_shared);
        assert_eq!(at(false).unwrap().target_port, Some(5432));
        assert_eq!(at(true).unwrap().target_port, None);
    }

    /// Extensions up to 0.3.0 know these three kinds and drop a frame with any other.
    #[test]
    fn a_kind_that_old_extensions_do_not_know_stays_out_of_their_way() {
        #[derive(Serialize)]
        struct Row {
            #[serde(flatten, serialize_with = "on_the_wire")]
            forward: Option<Forward>,
        }
        let row = |kind, target_port| {
            serde_json::to_value(Row {
                forward: Some(Forward { kind, target_port }),
            })
            .unwrap()
        };
        for kind in ["ssh", "socks", "kubectl"] {
            assert_eq!(
                row(kind, None),
                serde_json::json!({"forward": {"kind": kind}})
            );
        }
        assert_eq!(
            row("socat", Some(80)),
            serde_json::json!({"relay": {"kind": "socat", "target_port": 80}})
        );
        let nothing = serde_json::to_value(Row { forward: None }).unwrap();
        assert_eq!(nothing, serde_json::json!({}));
    }
}
