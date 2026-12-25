//! `socat` joins the two addresses that end its command line.

use super::{port, Forwards};
use crate::program::Program;

enum Address {
    Listener,
    /// A server, and its port if it has one.
    Server(Option<u16>),
}

pub fn read(program: &Program) -> Option<Forwards> {
    let [.., one, other] = program.whole_args()? else {
        return None;
    };
    let target = match (address(one)?, address(other)?) {
        (Address::Listener, Address::Server(port)) => port,
        (Address::Server(port), Address::Listener) => port,
        _ => return None,
    };
    program
        .runs("socat")
        .then(|| Forwards::all("socat", target))
}

/// Reads an address such as `TCP4-LISTEN:8080,fork`. One that leads to a program, a file
/// or a terminal is none here.
fn address(word: &str) -> Option<Address> {
    let (kind, parameters) = word.split(',').next()?.split_once(':')?;
    let kind = kind.to_ascii_lowercase();
    let (family, role) = kind.split_once('-').unwrap_or((&kind, "connect"));
    // Many families exist for each version of IP as well.
    match (family.trim_end_matches(['4', '6']), role) {
        ("tcp" | "inet" | "openssl" | "ssl" | "udp", "l" | "listen") | ("udp", "recvfrom") => {
            Some(Address::Listener)
        }
        (
            "tcp" | "inet" | "openssl" | "ssl" | "proxy" | "socks" | "socks4a" | "socks5" | "udp"
            | "sctp" | "dccp" | "vsock",
            "connect",
        )
        | ("udp", "sendto" | "datagram") => {
            Some(Address::Server(port(parameters.rsplit(':').next()?)))
        }
        ("unix" | "local" | "abstract", "connect" | "client") => Some(Address::Server(None)),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use crate::forward::sample::listener;

    #[test]
    fn socat_forwards_when_it_joins_a_listener_to_a_server() {
        for (command, target) in [
            (
                "socat TCP-LISTEN:8080,fork,reuseaddr TCP:db.invalid:5432",
                Some(5432),
            ),
            (
                "socat -d -d tcp4-l:8080 tcp4:192.0.2.7:80,nodelay",
                Some(80),
            ),
            ("socat1 TCP:[2001:db8::7]:443 TCP6-LISTEN:8080", Some(443)),
            (
                "socat OPENSSL-LISTEN:8080,cert=a.pem TCP:localhost:3000",
                Some(3000),
            ),
            (
                "socat TCP-L:8080 PROXY:gate.invalid:db.invalid:22,proxyport=3128",
                Some(22),
            ),
            (
                "socat TCP-L:8080 SOCKS4A:gate.invalid:db.invalid:25",
                Some(25),
            ),
            (
                "socat TCP-L:8080 SOCKS5-CONNECT:gate.invalid:1080:db.invalid:80",
                Some(80),
            ),
            ("socat TCP-L:8080 UDP4-SENDTO:192.0.2.7:53", Some(53)),
            (
                "socat UDP4-RECVFROM:8080,fork UDP4-SENDTO:192.0.2.7:53",
                Some(53),
            ),
            ("socat TCP-L:8080 TCP:db.invalid:postgresql", None),
            (
                "socat TCP-LISTEN:2375 UNIX-CONNECT:/var/run/docker.sock",
                None,
            ),
        ] {
            assert_eq!(
                listener(command, 8080),
                Some(("socat", target)),
                "{command}"
            );
        }
        for command in [
            "socat TCP-LISTEN:8080,fork EXEC:/bin/cat",
            "socat TCP-LISTEN:8080 SYSTEM:date",
            "socat TCP-LISTEN:8080 -",
            "socat TCP-LISTEN:8080 STDOUT",
            "socat TCP-LISTEN:8080 OPEN:/tmp/log,creat",
            "socat TCP-LISTEN:8080 FILE:/dev/ttyUSB0,b115200",
            "socat TCP-LISTEN:8080 PTY,link=/tmp/tty",
            "socat TCP-LISTEN:8080 TCP-LISTEN:8081",
            "socat UNIX-LISTEN:/tmp/a TCP:db.invalid:5432",
            "socat TCP:db.invalid:5432",
            "socat",
            "node TCP-LISTEN:8080 TCP:db.invalid:5432",
        ] {
            assert_eq!(listener(command, 8080), None, "{command}");
        }
    }
}
