//! What a row of the list stands for.

use std::collections::{HashMap, HashSet};

use super::App;
use crate::conn::Conn;
use crate::reach::{self, Reach};

/// One socket, or the two of a server that listens on IPv4 and on IPv6, as positions
/// in `App::conns`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Entry {
    pub first: usize,
    /// The IPv6 side of a server that has both.
    pub twin: Option<usize>,
}

/// All of `conns` that have a port. The system also reports sockets without one.
pub fn pair(conns: &[Conn]) -> Vec<Entry> {
    let sockets = || conns.iter().enumerate().filter(|(_, c)| c.port != 0);
    let sixes: HashMap<_, _> = sockets()
        .filter(|(_, c)| c.ipv6)
        .filter_map(|(i, c)| Some((server(c)?, i)))
        .collect();
    let twin = |c: &Conn| {
        let six = *sixes.get(&server(c)?)?;
        (conns[six].forward == c.forward).then_some(six)
    };
    let mut entries: Vec<_> = sockets()
        .map(|(first, c)| Entry {
            first,
            twin: if c.ipv6 { None } else { twin(c) },
        })
        .collect();
    let twins: HashSet<_> = entries.iter().filter_map(|e| e.twin).collect();
    entries.retain(|e| !twins.contains(&e.first));
    entries
}

/// What both sides of one server have in common. They serve the same computers: this
/// one only, or all.
fn server(c: &Conn) -> Option<(u32, &str, u16, bool)> {
    let everyone = match c.host() {
        "*" => true,
        "127.0.0.1" | "[::1]" => false,
        _ => return None,
    };
    (c.state == "LISTEN").then_some((c.pid?, c.proto, c.port, everyone))
}

impl App {
    pub fn sockets(&self, entry: Entry) -> impl Iterator<Item = &Conn> {
        let sides = [Some(entry.first), entry.twin];
        sides.into_iter().flatten().map(|i| &self.conns[i])
    }

    pub fn proto(&self, entry: Entry) -> String {
        let c = &self.conns[entry.first];
        match entry.twin {
            Some(_) => format!("{}46", c.proto),
            None => c.proto_label(),
        }
    }

    /// Of two sides, a tunnel may lead to one only. The more open one counts.
    pub fn reach(&self, entry: Entry) -> Option<Reach> {
        self.sockets(entry).filter_map(reach::of).max()
    }

    /// The clients of both sides, if they are known or at least some are.
    pub fn clients(&self, entry: Entry) -> Option<usize> {
        let known: usize = self.sockets(entry).filter_map(|c| c.clients).sum();
        let all = self.sockets(entry).all(|c| c.clients.is_some());
        (all || known > 0).then_some(known)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::conn::sample::listener;
    use crate::forward::Forward;

    fn socket(pid: u32, local: &str, ipv6: bool) -> Conn {
        let mut c = listener(3000, None, "", "");
        (c.pid, c.local, c.ipv6) = (Some(pid), local.into(), ipv6);
        c
    }

    #[test]
    fn two_sides_of_one_server_share_a_row() {
        let four = socket(7, "127.0.0.1:3000", false);
        let six = socket(7, "[::1]:3000", true);
        let everyone = [socket(7, "*:3000", true), socket(7, "*:3000", false)];
        let alone = |first| Entry { first, twin: None };
        let both = |first, six| Entry {
            first,
            twin: Some(six),
        };
        assert_eq!(pair(&[four.clone(), six.clone()]), [both(0, 1)]);
        assert_eq!(pair(&everyone), [both(1, 0)]);

        // Each of these keeps them apart.
        let mut forward = six.clone();
        forward.forward = Some(Forward {
            kind: "ssh",
            target_port: Some(80),
        });
        let mut other_proto = six.clone();
        other_proto.proto = "UDP";
        let mut connection = six.clone();
        connection.state = "ESTABLISHED".into();
        for other in [
            socket(8, "[::1]:3000", true),
            socket(7, "*:3000", true),
            socket(7, "[fe80::1]:3000", true),
            forward,
            other_proto,
            connection,
        ] {
            assert_eq!(pair(&[four.clone(), other]), [alone(0), alone(1)]);
        }
        // Without an owner nobody knows.
        let nobodys = [four, six].map(|mut c| {
            c.pid = None;
            c
        });
        assert_eq!(pair(&nobodys), [alone(0), alone(1)]);

        let mut unbound = socket(7, "*:0", false);
        unbound.port = 0;
        assert_eq!(pair(&[unbound]), []);
    }

    #[test]
    fn clients_of_both_sides_add_up() {
        for (four, six, sum) in [
            (Some(2), Some(1), Some(3)),
            (Some(0), Some(0), Some(0)),
            (Some(2), None, Some(2)),
            // The side that is not known may have some.
            (Some(0), None, None),
            (None, None, None),
        ] {
            let mut app = App::new();
            app.conns = vec![socket(7, "*:3000", false), socket(7, "*:3000", true)];
            (app.conns[0].clients, app.conns[1].clients) = (four, six);
            let entry = pair(&app.conns)[0];
            assert_eq!(app.clients(entry), sum, "{four:?} {six:?}");
            assert_eq!(app.proto(entry), "TCP46");
        }
    }
}
