//! `list` and `find`.

use anyhow::Result;

use super::{complain, printable, say, Outcome};
use crate::cli::Query;
use crate::filter::match_filter;
use crate::scan::{Conn, Scanner};
use crate::snapshot::Snapshot;

const AGES: [(u64, &str); 4] = [
    (86_400_000, "d"),
    (3_600_000, "h"),
    (60_000, "m"),
    (1_000, "s"),
];
const SIZES: [(u64, &str); 2] = [(1_000_000, "MB"), (1_000, "KB")];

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
        "PORT", "PROTO", "PID", "PROCESS", "SERVICE", "PROJECT", "AGE", "MEMORY", "ADDRESS",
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
                .map_or_else(unknown, |at| short(now.saturating_sub(at), &AGES)),
            c.memory_bytes.map_or_else(unknown, |n| short(n, &SIZES)),
            c.local.clone(),
        ]
        .map(|cell| printable(&cell))
    }));
    let widths: [usize; 9] = std::array::from_fn(|column| {
        let cells = rows.iter().map(|row| row[column].chars().count());
        cells.max().unwrap_or(0)
    });
    let lines: Vec<String> = rows
        .iter()
        .map(|row| {
            let cells = row.iter().zip(widths);
            let padded: Vec<String> = cells.map(|(cell, n)| format!("{cell:<n$}")).collect();
            padded.join("  ").trim_end().to_owned()
        })
        .collect();
    lines.join("\n")
}

/// `value` in the largest unit that it fills.
fn short(value: u64, units: &[(u64, &str)]) -> String {
    let fits = units.iter().find(|(size, _)| value >= *size);
    fits.or(units.last())
        .map(|(size, name)| format!("{}{name}", value / size))
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scan::sample::listener;

    #[test]
    fn table_lines_up_and_shows_what_is_known() {
        let mut web = listener(3000, None, "shop", "Next.js");
        (web.pid, web.started_at, web.memory_bytes) = (Some(41), Some(1_000), Some(182_400_000));
        let mut other = listener(53570, None, "", "");
        (other.ipv6, other.process) = (true, "evil\u{1b}[2J".into());
        let expected = "
PORT   PROTO  PID  PROCESS   SERVICE  PROJECT  AGE  MEMORY  ADDRESS
3000   TCP    41   node      Next.js  shop     2h   182MB   127.0.0.1:3000
53570  TCP6   -    evil\u{fffd}[2J  -        -        -    -       127.0.0.1:53570";
        assert_eq!(table(&[web, other], 7_201_000), expected[1..]);
    }

    #[test]
    fn ages_and_sizes_use_the_largest_unit_they_fill() {
        let ages = [0, 59_999, 60_000, 3_600_000, 86_400_000 * 12].map(|n| short(n, &AGES));
        assert_eq!(ages, ["0s", "59s", "1m", "1h", "12d"]);
        let sizes = [800, 999_999, 1_000_000, 1_450_000_000].map(|n| short(n, &SIZES));
        assert_eq!(sizes, ["0KB", "999KB", "1MB", "1450MB"]);
    }
}
