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
    /// Whether the internet reaches a listener at this address through the tunnel.
    pub fn opens(self, ip: IpAddr, port: u16) -> bool {
        self.server
            .is_some_and(|server| server.port == port && server.answers_at(ip.to_canonical()))
    }
}

impl Server {
    fn answers_at(self, ip: IpAddr) -> bool {
        match self.host {
            None => ip.is_loopback() || ip.is_unspecified(),
            // A listener for every IPv6 address can take IPv4 connections too.
            Some(host) if host.is_loopback() => {
                host == ip || ip.is_unspecified() && (host.is_ipv4() || ip.is_ipv6())
            }
            // Whether another address is one of this computer, only a listener there tells.
            Some(host) => host == ip,
        }
    }
}

/// Whether a process of this name may keep a tunnel. Linux cuts the names of processes.
pub fn is_likely(name: &str) -> bool {
    let name = plain(name);
    ["cloudflared", "ngrok", "autossh"]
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
        program.runs("autossh").then_some(Tunnel {
            tool: "autossh",
            server: None,
        })
    }
}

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
            "post-quantum",
            "pq",
            "proxy-no-happy-eyeballs",
            "quic-disable-pmtu-discovery",
            "socks5",
            "ssh-server",
            "ui",
            "use-reconnect-token",
        ],
    );
    if !matches!(line.words[..], [] | ["tunnel"] | ["tunnel", "run", ..]) {
        return None;
    }
    // With these it serves something else than the URL.
    let is_other = ["hello-world", "bastion"]
        .iter()
        .any(|name| line.option(name).is_some_and(|value| value != "false"));
    let url = line.option("url").filter(|_| !is_other);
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
/// along. So a tunnel can be missed, but nobody's value is taken for a port.
struct Line<'a> {
    words: Vec<&'a str>,
    options: Vec<(&'a str, &'a str)>,
}

impl<'a> Line<'a> {
    fn read(args: &[&'a str], switches: &[&str]) -> Self {
        let mut args = args.iter().copied();
        let (mut words, mut options) = (Vec::new(), Vec::new());
        while let Some(arg) = args.next() {
            // Both tools also take their options with one dash.
            let Some(option) = arg.strip_prefix("--").or(arg.strip_prefix('-')) else {
                words.push(arg);
                continue;
            };
            options.push(match option.split_once('=') {
                Some(named) => named,
                None if switches.contains(&option) => (option, ""),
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

    use super::{is_likely, read, Program, Tunnel};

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
            "ngrok http 3000",
            "ngrok http --log stdout --inspect=false localhost:3000",
            "ngrok http 3000 --url https://shop.example --basic-auth dev:private",
            "ngrok tcp --region eu 127.0.0.1:3000",
            "ngrok tls -pooling-enabled 3000 --binding public",
            "ngrok.exe http http://LOCALHOST:3000",
        ] {
            let found = tunnel(command).unwrap_or_else(|| panic!("{command}"));
            assert!(command.starts_with(found.tool));
            assert!(found.opens([127, 0, 0, 1].into(), 3000), "{command}");
            assert!(!found.opens([127, 0, 0, 1].into(), 5000), "{command}");
        }
        for (url, port) in [
            ("http://localhost", 80),
            ("https://dev:private@localhost/", 443),
        ] {
            let found = tunnel(&format!("ngrok http {url}")).unwrap();
            assert!(found.opens([127, 0, 0, 1].into(), port), "{url}");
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
            "cloudflared tunnel --url ssh://localhost",
            // The ssh below it has the forwards.
            "autossh -M 20000 -N -R 3000:localhost:3000 host.example",
        ] {
            let found = tunnel(command).unwrap_or_else(|| panic!("{command}"));
            for port in [22, 80, 3000, 4464, 20000] {
                assert!(!found.opens([127, 0, 0, 1].into(), port), "{command}");
                assert!(!found.opens([0, 0, 0, 0].into(), port), "{command}");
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
        for name in ["cloudflared-lin", "NGROK.EXE", "autossh"] {
            assert!(is_likely(name), "{name}");
        }
        assert!(!is_likely("ssh"));
    }

    #[test]
    fn every_listener_that_may_answer_counts() {
        let v4 = ["127.0.0.1", "0.0.0.0", "::ffff:127.0.0.1", "192.0.2.4"];
        let v6 = ["::1", "::", "fe80::1"];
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
            ("192.0.2.4", &["192.0.2.4"]),
        ] {
            let found = tunnel(&format!("ngrok http {host}:3000")).unwrap();
            for ip in v4.iter().chain(&v6) {
                let opens = found.opens(ip.parse().unwrap(), 3000);
                assert_eq!(opens, reached.contains(ip), "{ip} for {host}");
            }
        }
    }
}
