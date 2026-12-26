//! `list` and `find`.

use anyhow::Result;

use super::{align, complain, join, say, Outcome};
use crate::cli::Query;
use crate::conn::Conn;
use crate::filter::match_filter;
use crate::reach;
use crate::scan::Scanner;
use crate::snapshot::Snapshot;
use crate::units;

pub fn run(query: Option<&Query>, json: bool) -> Result<Outcome> {
    let mut snapshot = Snapshot::take(&mut Scanner::new(), true)?;
    snapshot.conns.retain(|c| {
        // The system also reports sockets that are not bound to a port yet.
        c.port != 0
            && match query {
                Some(Query::Port(port)) => c.port == *port,
                Some(Query::Text(text)) => match_filter(c, text),
                None => true,
            }
    });
    snapshot.conns.sort_by(|a, b| {
        (a.port, a.proto, &a.local, a.pid).cmp(&(b.port, b.proto, &b.local, b.pid))
    });
    let found = !snapshot.conns.is_empty();
    if json {
        say(&snapshot.to_string())?;
    } else if found {
        say(&table(&snapshot.conns, snapshot.ts))?;
    } else {
        complain("nothing found");
    }
    Ok(if found {
        Outcome::Done
    } else {
        Outcome::Nothing
    })
}

fn table(conns: &[Conn], now: u64) -> String {
    let unknown = || "-".to_owned();
    let mut rows = vec![[
        "PORT", "PROTO", "PID", "PROCESS", "SERVICE", "PROJECT", "AGE", "MEMORY", "REACH",
        "ADDRESS",
    ]
    .map(str::to_owned)];
    rows.extend(conns.iter().map(|c| {
        [
            c.port.to_string(),
            c.proto_label(),
            c.pid.map_or_else(unknown, |pid| pid.to_string()),
            c.process.clone(),
            c.service_label().unwrap_or_else(unknown),
            c.identity.project.clone().unwrap_or_else(unknown),
            c.started_at
                .map_or_else(unknown, |at| units::age(now.saturating_sub(at))),
            c.load
                .map_or_else(unknown, |load| units::size(load.memory_bytes)),
            reach::of(c).map_or_else(unknown, |reach| reach.label().into()),
            c.local.clone(),
        ]
    }));
    align(&mut rows);
    join(&rows)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::conn::sample::listener;
    use crate::load::Load;

    #[test]
    fn table_lines_up_and_shows_what_is_known() {
        let mut web = listener(3000, None, "shop", "Next.js");
        (web.pid, web.started_at) = (Some(41), Some(1_000));
        web.load = Some(Load {
            memory_bytes: 180_000_000,
            cpu_percent: None,
            processes: 5,
        });
        let mut other = listener(53570, None, "", "");
        (other.ipv6, other.process) = (true, "evil\u{1b}[2J".into());
        let mut datagrams = listener(53571, None, "", "");
        (datagrams.proto, datagrams.local) = ("UDP", "*:53571".into());
        let expected = "
PORT   PROTO  PID  PROCESS   SERVICE  PROJECT  AGE  MEMORY  REACH      ADDRESS
3000   TCP    41   node      Next.js  shop     2h   180MB   Localhost  127.0.0.1:3000
53570  TCP6   -    evil\u{fffd}[2J  -        -        -    -       Localhost  127.0.0.1:53570
53571  UDP    -    node      -        -        -    -       -          *:53571";
        assert_eq!(table(&[web, other, datagrams], 7_201_000), expected[1..]);
    }

    #[test]
    fn a_name_neither_looks_like_another_nor_moves_the_columns() {
        let mut turned = listener(3000, None, "shop\u{202e}pohs", "Vite");
        turned.process = "safe\u{2066}\u{200f}.exe".into();
        let mut wide = listener(3001, None, "港の店", "Vite");
        wide.process = "te\u{200b}a".into();
        let expected = "
PORT  PROTO  PID  PROCESS     SERVICE  PROJECT    AGE  MEMORY  REACH      ADDRESS
3000  TCP    -    safe\u{fffd}\u{fffd}.exe  Vite     shop\u{fffd}pohs  -    -       Localhost  127.0.0.1:3000
3001  TCP    -    tea         Vite     港の店     -    -       Localhost  127.0.0.1:3001";
        assert_eq!(table(&[turned, wide], 0), expected[1..]);
    }
}
