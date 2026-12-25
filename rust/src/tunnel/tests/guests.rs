//! Who gets in through the tunnels of each tool.

use super::{opens, tunnel, Guests, Opening, Program};

#[test]
fn the_arguments_of_a_tool_name_the_port_and_who_gets_in() {
    for (guests, commands) in [
        (
            Guests::Anybody,
            &[
                "node /usr/lib/node_modules/localtunnel/bin/lt.js --port 3000",
                "node --no-warnings node_modules/.bin/../localtunnel/bin/lt.js -p3000 -o",
                r"node.exe C:\npm\node_modules\localtunnel\bin\lt.js --local-https -p=3000",
                "node localtunnel/bin/lt.js -l 127.0.0.1 -h https://localtunnel.me/ -p 3000",
                "nodejs node_modules/localtunnel/bin/lt.js -p 3000 --local-https false",
                "bun node_modules/localtunnel/bin/lt.js --port 3000",
                "bore local 3000 --to bore.pub",
                "bore local --to=BORE.PUB -sprivate -p 8080 3000",
                "bore local -tbore.pub --local-host 0.0.0.0 -- 3000",
                "zrok share public 3000",
                "zrok -v share public --headless --insecure -b proxy localhost:3000",
                "zrok2.exe share public http://127.0.0.1:3000/app -n public:work",
                // Nothing is asked for.
                "zrok share public 3000 --oauth-provider= --basic-auth",
                "zrok2 share public --basic-auth-from-stdin=false --basic-auth-file= 3000",
                "devtunnel host -p 3000 --allow-anonymous",
                "devtunnel host work --verbose -p:5000 -p:3000 -a",
                "devtunnel.exe host -ap5000 3000",
                "devtunnel host --allow-anonymous True -p 3000",
                "tailscale funnel 3000",
                "tailscale --socket /tmp/ts funnel --set-path /app --yes localhost:3000",
                "tailscale funnel -bg=false --tcp 443 tcp://localhost:3000",
                "tailscale funnel --bg=F 3000",
                "tailscale funnel -bg=0 -yes 3000",
                "Tailscale funnel --https=8443 https+insecure://localhost:3000",
                "ngrok http 3000 --cidr-allow 192.0.2.0/24",
                "ngrok http 3000 --oauth= --oidc --basic-auth",
            ][..],
        ),
        (
            Guests::Unknown,
            &[
                // Whoever runs the server at the other end decides.
                "node localtunnel/bin/lt.js --port 3000 --host https://lt.example",
                "bore local 3000 -t bore.example",
                "ssh -R 80:localhost:3000 host.example",
                "ssh -fNR *:80:127.0.0.1:3000 host.example",
                "ssh host.example -R :0:[::ffff:127.0.0.1]:3000",
                "ssh -L 5000:localhost:5000 -R/run/app:localhost:3000 host.example",
                // The environment names it.
                "bore local 3000",
                // These were set up before.
                "zrok share reserved private --override-endpoint http://localhost:3000",
                "devtunnel host work -p 3000",
                // The option may have taken the name of a tunnel along.
                "devtunnel host --brand-new work -p 3000",
            ],
        ),
        (
            Guests::Password,
            &[
                "zrok share public 3000 --basic-auth dev:private",
                "zrok2 share public --basic-auth-from-stdin 3000",
                "zrok2 share public --basic-auth-file users 3000",
                "ngrok http 3000 --basic-auth dev:private",
            ],
        ),
        (
            Guests::Token,
            &[
                "zrok share private 3000",
                "zrok2 share private --open -b tcpTunnel localhost:3000",
            ],
        ),
        (
            Guests::Account,
            &[
                "zrok share public --oauth-provider google 3000",
                "devtunnel host -p 3000",
                "devtunnel host --port-numbers 5000 3000 --protocol https --expiration 2d",
                "devtunnel host --allow-anonymous=false -p 3000",
                "devtunnel host --allow-anonymous False -p 3000",
                "devtunnel host -p 3000 -a:FALSE",
                "tailscale serve 3000",
                "tailscale serve --http 80 --bg=false http://localhost:3000",
                "ngrok http 3000 --oauth google",
                "ngrok http --oidc https://id.example 3000",
            ],
        ),
    ] {
        for command in commands {
            let found = tunnel(command).unwrap_or_else(|| panic!("{command}"));
            let tool = found.tool;
            let opening = found.opens([127, 0, 0, 1].into(), 3000, |_| false);
            assert_eq!(opening, Some(Opening { guests, tool }), "{command}");
            for port in [22, 80, 443, 8080, 8443] {
                assert!(!opens(&found, [127, 0, 0, 1], port), "{command}");
            }
        }
    }
}

#[test]
fn a_dev_tunnel_opens_several_ports() {
    for command in [
        "devtunnel host -p 3000 5000",
        "devtunnel host -p3000 --port-numbers=5000",
    ] {
        let found = tunnel(command).unwrap();
        for (port, is_open) in [(3000, true), (4000, false), (5000, true)] {
            assert_eq!(opens(&found, [127, 0, 0, 1], port), is_open, "{command}");
        }
    }
}

#[test]
fn a_port_alone_is_looked_for_where_the_tool_does_so() {
    for (command, has_two) in [
        ("ngrok http 3000", true),
        ("node localtunnel/bin/lt.js -p 3000", true),
        ("bore local 3000", true),
        ("devtunnel host -p 3000", true),
        ("ssh -R 80:localhost:3000 host.example", true),
        // These two ask for the IPv4 address.
        ("tailscale funnel 3000", false),
        ("zrok share public 3000", false),
    ] {
        let found = tunnel(command).unwrap();
        assert!(opens(&found, [127, 0, 0, 1], 3000), "{command}");
        let v6 = std::net::Ipv6Addr::LOCALHOST;
        assert_eq!(opens(&found, v6, 3000), has_two, "{command}");
    }
}

#[test]
fn a_forward_in_an_option_of_ssh_counts_too() {
    for (option, is_open) in [
        ("RemoteForward 80 localhost:3000", true),
        ("remoteforward = [::1]:80 localhost:3000", true),
        ("RemoteForward=/run/app localhost:3000", true),
        ("RemoteForward 3000", false),
        ("RemoteForward 80 /run/app", false),
    ] {
        let args = ["ssh", "-N", "-o", option, "host.example"].map(Into::into);
        let found = super::read(&Program::new("ssh", None, &args, None));
        let found = found.unwrap_or_else(|| panic!("{option}"));
        assert_eq!(opens(&found, [127, 0, 0, 1], 3000), is_open, "{option}");
    }
    for option in ["LocalForward 80 localhost:3000", "RemoteForwards 1", "x"] {
        let args = ["ssh", "-o", option, "host.example"].map(Into::into);
        let found = super::read(&Program::new("ssh", None, &args, None));
        assert!(found.is_none(), "{option}");
    }
}

/// npm puts a link into a folder with other commands, and Node gets the path of that link.
#[cfg(unix)]
#[test]
fn a_link_to_localtunnel_is_followed() {
    let root = crate::detect::fixture::Fixture::new();
    root.file("lib/node_modules/localtunnel/bin/lt.js", "");
    root.file("lib/node_modules/other/bin/lt.js", "");
    std::fs::create_dir(root.0.join("bin")).unwrap();
    for (link, package, is_tunnel) in [("lt", "localtunnel", true), ("other/lt", "other", false)] {
        let link = root.0.join("bin").join(link);
        std::fs::create_dir_all(link.parent().unwrap()).unwrap();
        let script = root.0.join(format!("lib/node_modules/{package}/bin/lt.js"));
        std::os::unix::fs::symlink(script, &link).unwrap();
        let args = ["node", link.to_str().unwrap(), "-p", "3000"].map(Into::into);
        let found = super::read(&Program::new("node", None, &args, None));
        assert_eq!(found.is_some(), is_tunnel, "{package}");
    }
}
