//! The selected line, and how the selection stays with it.

#[cfg(test)]
mod tests;

use std::cmp::Reverse;

use super::{App, Entry, Line, Project};
use crate::scan::Conn;

/// What is selected, in a form that outlives the next scan.
#[derive(Clone, Debug)]
pub enum Target {
    Listener(Vec<Conn>),
    /// A folded header.
    Project(Project),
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
        self.cursor = stops[at.saturating_add_signed(rows).min(last)];
        self.choose();
    }

    /// Takes the selected line as the user's choice. A filter, a fold or a restart can hide
    /// that for a while, and it is selected again as soon as it is back.
    pub fn choose(&mut self) {
        let here = self.target();
        // A folded header stands for the row from which it was folded.
        let closest = self.closest(&here);
        let is_choice = closest.is_some_and(|(line, bonds)| line == self.cursor && bonds[1]);
        if !is_choice || self.selected_entry().is_some() {
            self.chosen = here.or(self.chosen.take());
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

    /// Shows the list again after the user changed the filter, the order or a fold.
    pub fn apply_filter_and_sort(&mut self) {
        let shown = self.target();
        self.arrange_around(&shown);
    }

    /// Shows what a scan found.
    pub(super) fn replace_connections(&mut self, conns: Vec<Conn>) {
        let shown = self.target();
        self.conns = conns;
        self.recompute_aggregates();
        self.arrange_around(&shown);
    }

    /// Builds the list, and selects in it what the user chose. While that is out of view,
    /// the cursor stays with what was `shown`, or else in its place.
    fn arrange_around(&mut self, shown: &Option<Target>) {
        self.arrange();
        let closest = self.closest(shown);
        let nearest = self.cursor.min(self.lines.len().saturating_sub(1));
        self.cursor = closest.map_or_else(|| self.stop_at(nearest), |(line, _)| line);
        // An open project has no line of its own, so its first row is meant from now on. At
        // the start, the first row of all counts as chosen.
        let is_chosen = closest.is_some_and(|(_, bonds)| bonds[0]);
        if (is_chosen || self.chosen.is_none()) && self.selected_entry().is_some() {
            self.chosen = self.target();
        }
    }

    /// The line with the strongest bond to the user's choice, or else to what was `shown`.
    /// A server that was started again has another process at its address, but other
    /// programs can be there too.
    fn closest(&self, shown: &Option<Target>) -> Option<(usize, [bool; 4])> {
        let bonds = self.lines.iter().map(|line| {
            [
                self.shows(line, &self.chosen, same_socket),
                self.shows(line, &self.chosen, same_address),
                self.shows(line, shown, same_socket),
                self.shows(line, shown, same_address),
            ]
        });
        bonds
            .enumerate()
            .filter(|(_, bonds)| bonds.contains(&true))
            .min_by_key(|(_, bonds)| Reverse(*bonds))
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
