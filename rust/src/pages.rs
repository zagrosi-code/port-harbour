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

/// Why a browser cannot show `c`, if that is so.
pub fn no_page(c: &Conn) -> Option<String> {
    if !c.is_listener() {
        return Some("Only a TCP listener serves pages".into());
    }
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
    let host = c.host();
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
    use serde_json::{json, Value};

    use super::*;
    use crate::conn::sample::{cases, listener};
    use crate::forward::Forward;

    #[test]
    fn a_page_opens_wherever_the_extension_opens_one() {
        for (c, case) in cases() {
            let opened = no_page(&c).is_none().then(|| url(&c));
            assert_eq!(json!(opened), case["url"], "{case}");
        }
    }

    #[test]
    fn the_tables_are_those_of_the_extension() {
        let shared: Value = serde_json::from_str(include_str!("../tests/pages.json")).unwrap();
        let mut names = NOT_WEB;
        names.sort_unstable();
        assert_eq!(json!(names), shared["no_page_from"]);
        for port in 1..=u16::MAX {
            let c = listener(port, None, "", "");
            let is_in = |table: &str| shared[table].as_array().unwrap().contains(&json!(port));
            assert_eq!(no_page(&c).is_some(), is_in("no_page_at"), "{port}");
            assert_eq!(url(&c).starts_with("https"), is_in("https_at"), "{port}");
        }
    }

    #[test]
    fn a_reason_names_what_answers_there() {
        for (port, framework, forward, reason) in [
            (5672, "RabbitMQ", None, "RabbitMQ serves no page"),
            (
                9300,
                "Elasticsearch",
                None,
                "Elasticsearch serves no page at port 9300",
            ),
            (
                5432,
                "",
                None,
                "Port 5432 is usually Postgres, which serves no page",
            ),
            (
                8080,
                "",
                Some(("ssh", Some(22))),
                "Port 22 is usually SSH, which serves no page",
            ),
            (
                1080,
                "",
                Some(("socks", None)),
                "A SOCKS forward serves no page",
            ),
            (
                8080,
                "",
                Some(("Cloud SQL", None)),
                "Cloud SQL serves no page",
            ),
        ] {
            let mut c = listener(port, None, "", framework);
            c.forward = forward.map(|(kind, target_port)| Forward { kind, target_port });
            assert_eq!(no_page(&c).as_deref(), Some(reason));
        }
        let mut c = listener(3000, None, "", "Vite");
        c.local = "[fe80::1]:3000".into();
        assert!(no_page(&c).unwrap().contains("link-local"));
        c.proto = "UDP";
        assert_eq!(
            no_page(&c).as_deref(),
            Some("Only a TCP listener serves pages")
        );
        assert!(NOT_WEB_PORTS
            .iter()
            .all(|&port| !well_known(port).is_empty()));
    }
}
