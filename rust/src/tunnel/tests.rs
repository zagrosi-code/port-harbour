//! What the arguments of each tool say.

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
