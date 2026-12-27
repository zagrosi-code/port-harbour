//! The selected line, and how the selection stays with it.

#[cfg(test)]
mod tests;

use std::cmp::Reverse;
use std::time::Instant;

use super::{App, Entry, Line, Project, SortKey};
use crate::conn::Conn;

/// What is selected, in a form that outlives the next scan.
#[derive(Clone, Debug)]
pub enum Target {
    Listener(Vec<Conn>),
    /// A folded header.
    Project(Project),
}

impl Target {
    fn project(&self) -> Project {
        match self {
            Self::Listener(sockets) => Project::of(&sockets[0]),
            Self::Project(project) => project.clone(),
        }
    }
}

fn same_address(a: &Conn, b: &Conn) -> bool {
    (a.proto, a.ipv6, &a.local, &a.remote) == (b.proto, b.ipv6, &b.local, &b.remote)
}

fn same_socket(a: &Conn, b: &Conn) -> bool {
    a.pid == b.pid && same_address(a, b)
}

impl App {
    /// The selected row. A folded header is none.
    pub fn selected_entry(&self) -> Option<Entry> {
        match self.lines.get(self.cursor)? {
            Line::Entry(entry) => Some(*entry),
            Line::Header(_) => None,
        }
    }

    pub fn selected_conn(&self) -> Option<&Conn> {
        self.selected_entry().map(|entry| &self.conns[entry.first])
    }

    /// The project of the selected line.
    pub fn selected_project(&self) -> Option<Project> {
        Some(match self.lines.get(self.cursor)? {
            Line::Entry(entry) => Project::of(&self.conns[entry.first]),
            Line::Header(group) => group.project.clone(),
        })
    }

    /// Moves the cursor by so many rows. It skips the headers of open projects.
    pub fn move_cursor(&mut self, rows: isize) {
        let stops: Vec<_> = (0..self.lines.len()).filter(|&i| self.is_stop(i)).collect();
        let Some(last) = stops.len().checked_sub(1) else {
            return;
        };
        let at = stops.iter().position(|&i| i == self.cursor).unwrap_or(0);
        let next = stops[at.saturating_add_signed(rows).min(last)];
        // A row that the user goes to is meant.
        if next != self.cursor {
            self.came_at = None;
        }
        self.cursor = next;
        self.choose();
    }

    /// Goes to the first line. In an order by load, the cursor stays there when others come to it.
    pub fn move_to_first(&mut self) {
        self.move_cursor(isize::MIN);
        self.stays_first = self.sort_key.is_by_load();
    }

    /// Takes the selected line as the user's choice. A filter, a fold or a restart can hide
    /// that for a while, and it is selected again as soon as it is back.
    pub fn choose(&mut self) {
        let Some(line) = self.lines.get(self.cursor) else {
            return;
        };
        self.stays_first = false;
        // A folded header stands for the row from which it was folded.
        let is_row = matches!(line, Line::Entry(_));
        let project = self.chosen.as_ref().map(Target::project);
        let hides_it =
            project == self.selected_project() && self.shows(line, &self.chosen, same_address);
        if is_row || !hides_it {
            self.chosen = self.target();
        }
    }

    /// Folds or unfolds the project of the selected line.
    pub fn toggle_fold(&mut self) {
        let Some(project) = self.selected_project() else {
            return;
        };
        if !self.folded.remove(&project) {
            self.folded.insert(project);
        }
        self.apply_filter_and_sort();
    }

    /// Puts the list in another order. Whoever wants one by load looks for the heaviest server, so
    /// the cursor stays on the first line until the user takes a row. The other orders give back
    /// what was chosen before.
    pub fn order_by(&mut self, key: SortKey, is_reverse: bool) {
        let has_taken_a_row = self.sort_key.is_by_load() && !self.stays_first;
        self.stays_first = key.is_by_load() && !has_taken_a_row;
        (self.sort_key, self.sort_reverse) = (key, is_reverse);
        self.apply_filter_and_sort();
    }

    /// Shows the list again after the user changed the filter, the order or a fold.
    pub fn apply_filter_and_sort(&mut self) {
        let shown = self.target();
        self.arrange_around(&shown);
    }

    /// Shows what a scan found.
    pub(super) fn replace_connections(&mut self, conns: Vec<Conn>) {
        let shown = self.target();
        // Before the first rows there is none that a key could be meant for. A filter can leave
        // none of them for a while, and then the next one comes by itself too.
        let before = (!self.conns.is_empty()).then(|| self.under_cursor());
        self.conns = conns;
        self.recompute_aggregates();
        self.arrange_around(&shown);
        if before.is_some_and(|before| before != self.under_cursor()) {
            self.came_at = Some(Instant::now());
        }
    }

    /// What a stop reaches from the selected line: a process, at its port.
    fn under_cursor(&self) -> Option<(Option<u32>, u16, &'static str)> {
        self.selected_conn().map(|c| (c.pid, c.port, c.proto))
    }

    /// Builds the list, and selects in it what the user chose. While that is out of view,
    /// the cursor stays with what was `shown`, or else in its place.
    fn arrange_around(&mut self, shown: &Option<Target>) {
        self.arrange();
        if self.stays_first {
            self.cursor = 0;
            return;
        }
        // The first of these that any line has decides. A server that was started again has
        // another process at its address, but other programs can be there too.
        let bonds = self.lines.iter().map(|line| {
            [
                self.shows(line, &self.chosen, same_socket),
                self.shows(line, &self.chosen, same_address),
                self.shows(line, shown, same_socket),
                self.shows(line, shown, same_address),
            ]
        });
        let closest = bonds
            .enumerate()
            .filter(|(_, bonds)| bonds.contains(&true))
            .min_by_key(|(_, bonds)| Reverse(*bonds));
        let nearest = self.cursor.min(self.lines.len().saturating_sub(1));
        self.cursor = closest.map_or_else(|| self.stop_at(nearest), |(line, _)| line);

        // An open project has no line of its own, so its first row is meant from now on. At
        // the start, the first row of all counts as chosen.
        let is_chosen = closest.is_some_and(|(_, bonds)| bonds[0]);
        if (is_chosen || self.chosen.is_none()) && self.selected_entry().is_some() {
            self.chosen = self.target();
        }
    }

    /// Whether the cursor may be on this line.
    fn is_stop(&self, line: usize) -> bool {
        !matches!(self.lines.get(line), Some(Line::Header(group)) if !group.folded)
    }

    /// This line, or the row below it if this is the header of an open project.
    fn stop_at(&self, line: usize) -> usize {
        if self.is_stop(line) {
            line
        } else {
            line + 1
        }
    }

    fn target(&self) -> Option<Target> {
        Some(match self.lines.get(self.cursor)? {
            Line::Entry(entry) => Target::Listener(self.sockets(*entry).cloned().collect()),
            Line::Header(group) => Target::Project(group.project.clone()),
        })
    }

    /// Whether `line` is `target` or the folded header that hides it.
    fn shows(&self, line: &Line, target: &Option<Target>, same: fn(&Conn, &Conn) -> bool) -> bool {
        let is_it = |entry: &Entry| match target {
            Some(Target::Listener(sockets)) => {
                let mut sides = self.sockets(*entry);
                sides.any(|c| sockets.iter().any(|old| same(c, old)))
            }
            // While it is open, these are its rows.
            Some(Target::Project(project)) => Project::of(&self.conns[entry.first]) == *project,
            None => false,
        };
        match line {
            Line::Entry(entry) => is_it(entry),
            Line::Header(group) => group.folded && group.entries.iter().any(is_it),
        }
    }
}
