//! Tunnels, read from the command lines of the tools that keep them open. Of such a line,
//! which can hold tokens and host names, only a port of this computer is used.

use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};

use crate::program::{plain, port, Program};

/// What a process does that keeps a tunnel open.
#[derive(Clone, Copy)]
pub struct Tunnel {
    pub tool: &'static str,
    /// The server that the internet can reach through it, if the arguments name one.
    server: Option<Server>,
}

#[derive(Clone, Copy, Debug, PartialEq)]
struct Server {
    /// `None` for `localhost`, which has an IPv4 and an IPv6 address.
    host: Option<IpAddr>,
    port: u16,
}

impl Tunnel {
    /// One whose arguments name no server.
    pub fn of(tool: &'static str) -> Self {
        Self { tool, server: None }
    }

    /// Whether the internet reaches a listener at this address through the tunnel. `is_own`
    /// tells whether an address is one of this computer.
    pub fn opens(self, ip: IpAddr, port: u16, is_own: impl Fn(IpAddr) -> bool) -> bool {
        self.server.is_some_and(|server| {
            server.port == port && server.answers_at(ip.to_canonical(), is_own)
        })
    }
}

impl Server {
    fn answers_at(self, ip: IpAddr, is_own: impl Fn(IpAddr) -> bool) -> bool {
        match self.host {
            None => ip.is_loopback() || ip.is_unspecified(),
            Some(host) if host == ip => true,
            // A listener for every IPv6 address can take IPv4 connections too.
            Some(host) => {
                let is_for_all = ip.is_unspecified() && (host.is_ipv4() || ip.is_ipv6());
                is_for_all && (host.is_loopback() || is_own(host))
            }
        }
    }
}

/// Whether a process of this name may keep a tunnel or a forward that no listener of its own
/// shows. Linux cuts the names of processes.
pub fn is_likely(name: &str) -> bool {
    let name = plain(name);
    [
        "cloudflared",
        "ngrok",
        "autossh",
        "socat",
        "cloud-sql-proxy",
        "cloud_sql_proxy",
        "alloydb-auth-pr",
    ]
    .iter()
    .any(|tool| name.starts_with(tool))
}

pub fn read(program: &Program) -> Option<Tunnel> {
    if program.is_release_of("cloudflared") {
        cloudflared(program.args())
    } else if program.runs("ngrok") {
        ngrok(program.args())
    } else {
        // The ssh that it starts has the forwards, and ends together with it.
        program.runs("autossh").then(|| Tunnel::of("autossh"))
    }
}

/// What follows `cloudflared tunnel` to do something else than to run one. Any other word is
/// the name of a tunnel, after an option that is not known has taken `run` along.
const COMMANDS: [&str; 14] = [
    "cleanup",
    "create",
    "db-connect",
    "delete",
    "diag",
    "info",
    "ingress",
    "list",
    "login",
    "proxy-dns",
    "ready",
    "route",
    "token",
    "vnet",
];

/// `cloudflared tunnel --url http://localhost:3000`. Without `--url` a file or Cloudflare
/// says where the tunnel leads.
fn cloudflared(args: &[&str]) -> Option<Tunnel> {
    let line = Line::read(
        args,
        &[
            "bastion",
            "disable-path-normalization",
            "f",
            "force",
            "hello-world",
            "http2-origin",
            "is-autoupdated",
            "management-diagnostics",
            "match-sni-to-host",
            "no-autoupdate",
            "no-chunked-encoding",
            "no-prechecks",
            "no-tls-verify",
            "overwrite-dns",
            "post-quantum",
            "pq",
            "proxy-dns",
            "proxy-no-happy-eyeballs",
            "quic-disable-pmtu-discovery",
            "socks5",
            "ssh-server",
            "ui",
            "use-reconnect-token",
        ],
    );
    let runs = match line.words[..] {
        // An option that is not known can take `tunnel` along.
        [] | ["tunnel"] | ["tunnel", "run", ..] | ["run", ..] => true,
        ["tunnel", command, ..] if !COMMANDS.contains(&command) => false,
        _ => return None,
    };
    // With these it serves something else than the URL.
    let is_other = ["hello-world", "bastion"]
        .iter()
        .any(|name| line.option(name).is_some_and(|value| value != "false"));
    let url = line.option("url").filter(|_| runs && !is_other);
    Some(Tunnel {
        tool: "cloudflared",
        server: url.and_then(server),
    })
}

/// `ngrok http 3000`. `start` and `service` read a file that says where the tunnels lead.
fn ngrok(args: &[&str]) -> Option<Tunnel> {
    let line = Line::read(
        args,
        &[
            "all",
            "compression",
            "inspect",
            "none",
            "pooling-enabled",
            "upstream-tls-verify",
            "websocket-tcp-converter",
        ],
    );
    let target = match line.words[..] {
        ["http" | "tcp" | "tls", target, ..] => Some(target),
        ["http" | "tcp" | "tls" | "start" | "service", ..] => None,
        _ => return None,
    };
    // Other endpoints are for the account's own tunnels or for a cluster.
    let is_public = line.option("binding").is_none_or(|kind| kind == "public")
        && !line.option("url").is_some_and(|url| {
            let address = url.rsplit("://").next().unwrap_or_default();
            let host = address.split(['/', ':']).next().unwrap_or_default();
            host.ends_with(".internal")
        });
    let here = |port| Server { host: None, port };
    let server = |target| port(target).map(here).or_else(|| server(target));
    Some(Tunnel {
        tool: "ngrok",
        server: target.filter(|_| is_public).and_then(server),
    })
}

/// A command line taken apart. An option that is none of the switches takes the next word
/// along, unless that is an option too. So a server can be missed, but nobody's value is
/// taken for a port.
struct Line<'a> {
    words: Vec<&'a str>,
    options: Vec<(&'a str, &'a str)>,
}

impl<'a> Line<'a> {
    fn read(args: &[&'a str], switches: &[&str]) -> Self {
        let mut args = args.iter().copied().peekable();
        let (mut words, mut options) = (Vec::new(), Vec::new());
        while let Some(arg) = args.next() {
            // Both tools also take their options with one dash.
            let Some(option) = arg.strip_prefix("--").or(arg.strip_prefix('-')) else {
                words.push(arg);
                continue;
            };
            let is_switch =
                switches.contains(&option) || args.peek().is_some_and(|next| next.starts_with('-'));
            options.push(match option.split_once('=') {
                Some(named) => named,
                None if is_switch => (option, ""),
                None => (option, args.next().unwrap_or_default()),
            });
        }
        Self { words, options }
    }

    /// The value of an option. The last one counts.
    fn option(&self, name: &str) -> Option<&'a str> {
        let mut options = self.options.iter().rev();
        options.find(|(option, _)| *option == name).map(|o| o.1)
    }
}

/// The server at `localhost:3000` or `https://[::1]`, if it has an address and not a name,
/// which could be anywhere.
fn server(url: &str) -> Option<Server> {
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

#[cfg(test)]
mod tests {
    use std::ffi::OsString;
    use std::net::IpAddr;

    use super::{is_likely, read, Program, Tunnel};

    /// Whether a tunnel opens the listener at `ip`, on a computer that is also 192.0.2.4 and
    /// 2001:db8::4.
    fn opens(tunnel: Tunnel, ip: impl Into<IpAddr>, port: u16) -> bool {
        let is_own = |ip: IpAddr| ["192.0.2.4", "2001:db8::4"].contains(&&*ip.to_string());
        tunnel.opens(ip.into(), port, is_own)
    }

    fn tunnel(command: &str) -> Option<Tunnel> {
        let args: Vec<_> = command.split(' ').map(OsString::from).collect();
        let name = args[0].to_str().unwrap();
        let tunnel = read(&Program::new(name, None, &args, None));
        assert!(tunnel.is_none() || is_likely(name), "{command}");
        tunnel
    }

    #[test]
    fn a_tunnel_leads_to_the_port_that_its_arguments_name() {
        for command in [
            "cloudflared tunnel --url http://localhost:3000",
            "cloudflared tunnel --url localhost:3000 --no-autoupdate",
            "cloudflared --no-autoupdate tunnel --url=http://127.0.0.1:3000/app",
            "cloudflared-linux-amd64 -url http://localhost:3000",
            "cloudflared.exe tunnel --metrics localhost:5000 run --url tcp://localhost:3000 work",
            "cloudflared tunnel --name work --url http://0.0.0.0:3000 --hello-world=false",
            "cloudflared tunnel --name work --overwrite-dns --url http://localhost:3000",
            // Whatever a later version can do, an option is not the value of another one.
            "cloudflared tunnel --brand-new --url http://localhost:3000",
            "cloudflared --brand-new tunnel run --url http://localhost:3000 work",
            "ngrok http 3000 --brand-new --region eu",
            "ngrok http 3000",
            "ngrok http --log stdout --inspect=false localhost:3000",
            "ngrok http 3000 --url https://shop.example --basic-auth dev:private",
            "ngrok tcp --region eu 127.0.0.1:3000",
            "ngrok tls -pooling-enabled 3000 --binding public",
            "ngrok.exe http http://LOCALHOST:3000",
        ] {
            let found = tunnel(command).unwrap_or_else(|| panic!("{command}"));
            assert!(command.starts_with(found.tool));
            assert!(opens(found, [127, 0, 0, 1], 3000), "{command}");
            assert!(!opens(found, [127, 0, 0, 1], 5000), "{command}");
        }
        for (url, port) in [
            ("http://localhost", 80),
            ("https://dev:private@localhost/", 443),
            ("ssh://localhost", 22),
            ("rdp://localhost", 3389),
            ("smb://localhost", 445),
        ] {
            let found = tunnel(&format!("cloudflared tunnel --url {url}")).unwrap();
            assert!(opens(found, [127, 0, 0, 1], port), "{url}");
        }
    }

    #[test]
    fn a_tunnel_that_names_no_port_of_this_computer_claims_none() {
        for command in [
            // The way is in a file, or Cloudflare knows it.
            "cloudflared --config work.yml tunnel run",
            "cloudflared tunnel run --token private",
            "ngrok start --all",
            "ngrok service run --config=ngrok.yml",
            // They serve something of their own.
            "cloudflared tunnel --hello-world --url http://localhost:3000",
            "cloudflared tunnel --bastion --url http://localhost:3000",
            "cloudflared tunnel --unix-socket /tmp/app",
            "ngrok http file:///srv/3000",
            // These names can be anybody's.
            "cloudflared tunnel --url http://app.test:3000",
            "ngrok http nas.lan:3000",
            // Nobody outside the account gets in.
            "ngrok http 3000 --binding internal",
            "ngrok http 3000 --binding=kubernetes --url http://app.shop",
            "ngrok http 3000 --url https://shop.internal/",
            // An option that is not known could have a port for its value.
            "ngrok http --brand-new 3000",
            "ngrok http 70000",
            "cloudflared tunnel --brand-new run --url http://localhost:3000 work",
            "cloudflared --brand-new tunnel run work",
            "cloudflared tunnel --url tcp://localhost",
            // The ssh below it has the forwards.
            "autossh -M 20000 -N -R 3000:localhost:3000 host.example",
        ] {
            let found = tunnel(command).unwrap_or_else(|| panic!("{command}"));
            for port in [22, 80, 3000, 4464, 20000] {
                assert!(!opens(found, [127, 0, 0, 1], port), "{command}");
                assert!(!opens(found, [0, 0, 0, 0], port), "{command}");
            }
        }
    }

    #[test]
    fn other_programs_and_other_uses_of_the_tools_keep_no_tunnel() {
        for command in [
            "cloudflared tunnel list",
            "cloudflared tunnel login --url http://localhost:3000",
            "cloudflared access tcp --hostname db.invalid --url localhost:3000",
            "cloudflared proxy-dns --port 3000",
            "cloudflared update",
            "cloudflared-operator tunnel --url http://localhost:3000",
            "ngrok",
            "ngrok config check",
            "ngrok api endpoints list",
            "ngrokd http 3000",
            "node ngrok http 3000",
            "ssh -R 80:localhost:3000 host.example",
            "tailscale funnel 3000",
        ] {
            assert!(tunnel(command).is_none(), "{command}");
        }
        for name in [
            "cloudflared-lin",
            "NGROK.EXE",
            "autossh",
            "socat1",
            "cloud-sql-proxy",
            "cloud_sql_proxy",
            "alloydb-auth-pr",
        ] {
            assert!(is_likely(name), "{name}");
        }
        assert!(!is_likely("ssh"));
    }

    #[test]
    fn every_listener_that_may_answer_counts() {
        let v4 = ["127.0.0.1", "0.0.0.0", "::ffff:127.0.0.1", "192.0.2.4"];
        let v6 = ["::1", "::", "fe80::1", "2001:db8::4"];
        for (host, reached) in [
            // The system tries both kinds of address.
            (
                "localhost",
                &["127.0.0.1", "0.0.0.0", "::ffff:127.0.0.1", "::1", "::"][..],
            ),
            // One IPv6 socket can serve both.
            (
                "127.0.0.1",
                &["127.0.0.1", "0.0.0.0", "::ffff:127.0.0.1", "::"],
            ),
            ("[::1]", &["::1", "::"]),
            ("[::]", &["::1", "::"]),
            // Another address of this computer, also for a server that listens at all of them.
            ("192.0.2.4", &["192.0.2.4", "0.0.0.0", "::"]),
            ("[2001:db8::4]", &["2001:db8::4", "::"]),
            // Another computer.
            ("192.0.2.9", &[]),
        ] {
            let found = tunnel(&format!("ngrok http {host}:3000")).unwrap();
            for ip in v4.iter().chain(&v6) {
                let is_open = opens(found, ip.parse::<IpAddr>().unwrap(), 3000);
                assert_eq!(is_open, reached.contains(ip), "{ip} for {host}");
            }
        }
    }
}
