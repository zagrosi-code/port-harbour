//! The selected line, and how the selection stays with it.

#[cfg(test)]
mod tests;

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
        // A folded header stands for the row from which it was folded.
        if self.line_of(&self.chosen) != Some(self.cursor) {
            self.chosen = self.target().or(self.chosen.take());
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
        let chosen = self.line_of(&self.chosen);
        let nearest = || self.cursor.min(self.lines.len().saturating_sub(1));
        let line = chosen.or(self.line_of(shown)).unwrap_or_else(nearest);
        self.cursor = self.stop_at(line);
        // An open project has no line of its own, so its first row is meant from now on. At
        // the start, the first row of all counts as chosen.
        let is_choice = chosen.is_some() || self.chosen.is_none();
        if is_choice && self.selected_entry().is_some() {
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

    /// Where `target` is, or the folded header that hides it.
    fn line_of(&self, target: &Option<Target>) -> Option<usize> {
        let line = match target.as_ref()? {
            Target::Listener(sockets) => {
                let find = |same: fn(&Conn, &Conn) -> bool| {
                    let is_it = |entry: &Entry| {
                        let mut sides = self.sockets(*entry);
                        sides.any(|c| sockets.iter().any(|old| same(c, old)))
                    };
                    self.lines.iter().position(|line| match line {
                        Line::Entry(entry) => is_it(entry),
                        Line::Header(group) => group.folded && group.entries.iter().any(is_it),
                    })
                };
                // A server that was started again has another process at its address.
                find(|a, b| a.pid == b.pid && same_address(a, b)).or_else(|| find(same_address))?
            }
            // An order without headers has only its rows.
            Target::Project(project) => self.lines.iter().position(|line| match line {
                Line::Entry(entry) => Project::of(&self.conns[entry.first]) == *project,
                Line::Header(group) => group.project == *project,
            })?,
        };
        Some(self.stop_at(line))
    }
}
