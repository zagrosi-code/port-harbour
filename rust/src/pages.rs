//! Which listeners serve pages, and at which address. The tables and the rules are
//! those of the extension: `NOT_WEB` and `servesPages` in `src/rows.ts`, the others in
//! `src/addresses.ts`.

use std::net::Ipv4Addr;

use crate::conn::Conn;
use crate::services::well_known;

/// A browser cannot talk to these detected servers, nor through the two proxies for
/// databases.
const NOT_WEB: [&str; 10] = [
    "PostgreSQL",
    "MySQL",
    "MariaDB",
    "MongoDB",
    "Redis",
    "Memcached",
    "Kafka",
    "RabbitMQ",
    "Cloud SQL",
    "AlloyDB",
];

/// A browser cannot talk to what usually answers at these ports: files, shells and
/// desktops, then mail and chat, names and directories, databases, and brokers.
const NOT_WEB_PORTS: [u16; 33] = [
    20, 21, 22, 23, 445, 2049, 3389, 25, 110, 143, 465, 587, 993, 995, 6666, 53, 389, 636, 2376,
    4369, 1433, 1521, 3306, 5432, 6379, 9300, 11211, 27017, 50000, 4222, 5672, 9092, 25565,
];

const TLS_PORTS: [u16; 3] = [443, 6443, 8443];

/// Why a browser cannot show the listener `c`, if that is so.
pub fn no_page(c: &Conn) -> Option<String> {
    match c.forward.map(|forward| forward.kind) {
        Some("socks") => return Some("A SOCKS forward serves no page".into()),
        Some(kind) if NOT_WEB.contains(&kind) => return Some(format!("{kind} serves no page")),
        _ => {}
    }
    // A URL cannot name the network interface that such an address needs.
    if c.local.starts_with("[fe80:") {
        return Some("A browser cannot open a link-local address".into());
    }
    let port = answering_port(c);
    match c.identity.framework {
        // RabbitMQ serves its management page from the broker's own process.
        _ if port == 15672 => None,
        Some(name) if NOT_WEB.contains(&name) => Some(format!("{name} serves no page")),
        // From 9300 on, its nodes talk to each other.
        Some(name @ "Elasticsearch") if (9300..9400).contains(&port) => {
            Some(format!("{name} serves no page at port {port}"))
        }
        None if NOT_WEB_PORTS.contains(&port) => {
            let service = well_known(port);
            Some(format!(
                "Port {port} is usually {service}, which serves no page"
            ))
        }
        _ => None,
    }
}

/// A forward speaks what its target speaks, whichever port it was given here.
pub fn answering_port(c: &Conn) -> u16 {
    let target = c.forward.and_then(|forward| forward.target_port);
    target.unwrap_or(c.port)
}

/// Where programs on this computer reach `c`.
pub fn address(c: &Conn) -> String {
    let host = c.local.rsplit_once(':').map_or("", |(host, _)| host);
    let mapped = host
        .strip_prefix("[::ffff:")
        .and_then(|h| h.strip_suffix(']'));
    let host = match mapped
        .filter(|h| h.parse::<Ipv4Addr>().is_ok())
        .unwrap_or(host)
    {
        "*" | "0.0.0.0" | "[::]" | "[::1]" => "localhost",
        host => host,
    };
    format!("{host}:{}", c.port)
}

pub fn url(c: &Conn) -> String {
    let is_tls = TLS_PORTS.contains(&answering_port(c));
    let scheme = if is_tls { "https" } else { "http" };
    format!("{scheme}://{}", address(c))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::conn::sample::listener;
    use crate::forward::Forward;

    #[test]
    fn a_page_opens_wherever_the_extension_opens_one() {
        let forward = |kind, target_port| Some(Forward { kind, target_port });
        for (port, framework, forward, reason) in [
            (3000, "Next.js", None, None),
            (3000, "", None, None),
            (80, "", None, None),
            (15672, "RabbitMQ", None, None),
            (5672, "RabbitMQ", None, Some("RabbitMQ serves no page")),
            (3000, "PostgreSQL", None, Some("PostgreSQL serves no page")),
            (9200, "Elasticsearch", None, None),
            (
                9300,
                "Elasticsearch",
                None,
                Some("Elasticsearch serves no page at port 9300"),
            ),
            // What was recognised counts more than the number.
            (5432, "Vite", None, None),
            (
                5432,
                "",
                None,
                Some("Port 5432 is usually Postgres, which serves no page"),
            ),
            // Behind a forward, the target counts.
            (5432, "", forward("ssh", Some(80)), None),
            (
                8080,
                "",
                forward("ssh", Some(22)),
                Some("Port 22 is usually SSH, which serves no page"),
            ),
            (8080, "", forward("ssh", None), None),
            (
                1080,
                "",
                forward("socks", None),
                Some("A SOCKS forward serves no page"),
            ),
            (8080, "", forward("Cloud Run", None), None),
            (
                8080,
                "",
                forward("Cloud SQL", None),
                Some("Cloud SQL serves no page"),
            ),
        ] {
            let mut c = listener(port, None, "", framework);
            c.forward = forward;
            assert_eq!(
                no_page(&c).as_deref(),
                reason,
                "{port} {framework} {forward:?}"
            );
        }
        let mut c = listener(3000, None, "", "Vite");
        c.local = "[fe80::1]:3000".into();
        assert!(no_page(&c).unwrap().contains("link-local"));
        assert!(NOT_WEB_PORTS
            .iter()
            .all(|&port| !well_known(port).is_empty()));
    }

    #[test]
    fn an_address_is_one_that_a_browser_reaches() {
        for (local, port, target, expected) in [
            ("127.0.0.1:3000", 3000, None, "http://127.0.0.1:3000"),
            ("*:3000", 3000, None, "http://localhost:3000"),
            ("[::1]:3000", 3000, None, "http://localhost:3000"),
            (
                "[2001:db8::7]:3000",
                3000,
                None,
                "http://[2001:db8::7]:3000",
            ),
            ("[::ffff:192.0.2.7]:80", 80, None, "http://192.0.2.7:80"),
            ("*:8443", 8443, None, "https://localhost:8443"),
            ("*:9000", 9000, Some(443), "https://localhost:9000"),
            ("*:443", 443, Some(8000), "http://localhost:443"),
        ] {
            let mut c = listener(port, None, "", "");
            c.local = local.into();
            c.forward = target.map(|port| Forward {
                kind: "ssh",
                target_port: Some(port),
            });
            assert_eq!(url(&c), expected);
        }
    }
}
