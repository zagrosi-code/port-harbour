//! Totals, history and the busiest processes.

use std::collections::{HashMap, VecDeque};

use super::App;

pub const HISTORY_LEN: usize = 240;

#[derive(Clone, Debug)]
pub struct ProcAgg {
    pub name: String,
    pub count: usize,
}

impl App {
    pub(super) fn recompute_aggregates(&mut self) {
        self.tcp_count = 0;
        self.udp_count = 0;
        self.listen_count = 0;
        self.estab_count = 0;
        self.ipv6_count = 0;
        let mut bag = HashMap::new();
        for c in &self.conns {
            self.tcp_count += usize::from(c.proto == "TCP");
            self.udp_count += usize::from(c.proto == "UDP");
            self.listen_count += usize::from(c.state == "LISTEN");
            self.estab_count += usize::from(c.state == "ESTABLISHED");
            self.ipv6_count += usize::from(c.ipv6);
            *bag.entry(c.process.as_str()).or_insert(0) += 1;
        }
        self.proc_count = bag.len();
        let total = self.conns.len() as u64;
        push_bounded(&mut self.hist_total, (self.scanned_at, total));
        self.peak_total = self.peak_total.max(total);

        let mut top: Vec<ProcAgg> = bag
            .into_iter()
            .map(|(name, count)| ProcAgg {
                name: name.to_owned(),
                count,
            })
            .collect();
        top.sort_by(|a, b| b.count.cmp(&a.count).then(a.name.cmp(&b.name)));
        top.truncate(5);
        self.top_procs = top;
    }
}

fn push_bounded<T>(v: &mut VecDeque<T>, x: T) {
    if v.len() == HISTORY_LEN {
        v.pop_front();
    }
    v.push_back(x);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::conn::sample::listener;

    #[test]
    fn aggregate_counts_and_history_follow_whole_snapshots() {
        let mut app = App::new();
        let mut udp = listener(53, None, "", "");
        udp.proto = "UDP";
        udp.ipv6 = true;
        udp.process = "dns".into();
        let mut client = listener(443, None, "", "");
        client.state = "ESTABLISHED".into();
        app.conns = vec![udp, client, listener(80, None, "", "")];
        app.recompute_aggregates();
        assert_eq!(
            (
                app.tcp_count,
                app.udp_count,
                app.listen_count,
                app.estab_count,
                app.ipv6_count
            ),
            (2, 1, 2, 1, 1)
        );
        assert_eq!(
            app.top_procs
                .iter()
                .map(|p| (p.name.as_str(), p.count))
                .collect::<Vec<_>>(),
            [("node", 2), ("dns", 1)]
        );
        // The panel has room for a few of them, and still counts all.
        let mut many = vec![listener(80, None, "", ""); 9];
        for (i, c) in many.iter_mut().enumerate() {
            c.process = format!("server-{i}");
        }
        app.conns = many;
        app.recompute_aggregates();
        assert_eq!((app.top_procs.len(), app.proc_count), (5, 9));
        app.conns.clear();
        for _ in 0..HISTORY_LEN {
            app.recompute_aggregates();
        }
        assert_eq!(app.peak_total, 9);
        assert_eq!(app.hist_total.len(), HISTORY_LEN);
        assert!(app.hist_total.iter().all(|(_, total)| *total == 0));
        assert!(app.top_procs.is_empty());
    }
}
