//! Who can reach a listener, as far as its address and the tunnels that run here tell. A
//! firewall may still keep others out. `src/reach.ts` says the same, and the tests of both
//! read `tests/listeners.json`.

use std::net::IpAddr;

use crate::conn::Conn;
use crate::tunnel::Guests;

/// From the fewest to the most.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Reach {
    Localhost,
    Network,
    Internet,
}

impl Reach {
    /// The words are those of the extension.
    pub fn label(self) -> &'static str {
        match self {
            Self::Localhost => "Localhost",
            Self::Network => "Network",
            Self::Internet => "Internet",
        }
    }

    /// Whether lower-case `text` starts a word for it. What the internet reaches, the network
    /// does too.
    pub fn is_called(self, text: &str) -> bool {
        let words: &[&str] = match self {
            Self::Localhost => &["localhost"],
            Self::Network => &["network"],
            Self::Internet => &["internet", "network"],
        };
        words.iter().any(|word| word.starts_with(text))
    }
}

/// Only for TCP: a socket for datagrams may be a client's. `Internet` is for what anybody can
/// open, not for a tunnel that asks its guests for something or may do so.
pub fn of(c: &Conn) -> Option<Reach> {
    c.is_listener().then(|| match c.opening {
        Some(opening) if opening.guests == Guests::Anybody => Reach::Internet,
        None if !is_open(c) => Reach::Localhost,
        _ => Reach::Network,
    })
}

fn is_open(c: &Conn) -> bool {
    let ip = c.host().trim_matches(['[', ']']).parse::<IpAddr>();
    !ip.is_ok_and(|ip| ip.to_canonical().is_loopback())
}

/// The setting that closes `c` to the network, if it is a database or a queue that listens
/// there. A tunnel would still lead to it. All of them are from the documentation of these
/// servers.
pub fn keep_local(c: &Conn) -> Option<&'static str> {
    let is_closable = c.is_listener() && c.opening.is_none() && is_open(c);
    let name = c.identity.framework.filter(|_| is_closable)?;
    Some(match (name, c.port) {
        ("PostgreSQL", _) => "listen_addresses = 'localhost'",
        ("MySQL", 33060) => "mysqlx-bind-address = 127.0.0.1",
        ("MySQL" | "MariaDB", _) => "bind-address = 127.0.0.1",
        ("MongoDB", _) => "bindIp: 127.0.0.1",
        ("Redis", _) => "bind 127.0.0.1 -::1",
        ("Memcached", _) => "-l 127.0.0.1",
        ("RabbitMQ", 5672) => "listeners.tcp.1 = 127.0.0.1:5672",
        ("RabbitMQ", 15672) => "management.tcp.ip = 127.0.0.1",
        ("RabbitMQ", 25672) => "distribution.listener.interface = 127.0.0.1",
        ("Kafka", 9092) => "PLAINTEXT://127.0.0.1:9092 in listeners",
        ("Elasticsearch", 9300..=9399) => "transport.host: _local_",
        ("Elasticsearch", _) => "http.host: _local_",
        ("MinIO", 9000) => "--address 127.0.0.1:9000",
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::{keep_local, of};
    use crate::conn::sample::{cases, listener};
    use crate::filter::match_filter;

    #[test]
    fn a_row_says_who_can_reach_it() {
        for (mut c, case) in cases() {
            let reach = of(&c).map(|reach| reach.label());
            assert_eq!(json!(reach), case["reach"], "{case}");
            // The case is what the scanner prints, so the extension reads what it gets.
            c.keep_local = keep_local(&c);
            let printed = serde_json::to_value(&c).unwrap();
            let row = case["row"].as_object().unwrap();
            for (key, value) in row {
                assert_eq!(printed[key], *value, "{key} of {case}");
            }
            assert_eq!(printed.get("keep_local"), row.get("keep_local"), "{case}");
        }
    }

    #[test]
    fn a_filter_finds_the_words() {
        for (c, case) in cases() {
            let finds = |text| match_filter(&c, text);
            let reach = case["reach"].as_str();
            assert_eq!(finds("localhost"), reach == Some("Localhost"), "{case}");
            // What the internet reaches, the network does too.
            let is_open = matches!(reach, Some("Network" | "Internet"));
            assert_eq!(finds("network"), is_open, "{case}");
            assert_eq!(finds("internet"), reach == Some("Internet"), "{case}");
        }
        // Whoever looks for a name does not mean every server here.
        assert!(!match_filter(&listener(3000, None, "", ""), "host"));
    }
}
