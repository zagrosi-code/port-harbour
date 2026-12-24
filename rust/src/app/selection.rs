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

    /// Takes what is selected as what the user wants. A filter or a fold can hide it, and
    /// then it is selected again as soon as it is back.
    pub fn choose(&mut self) {
        self.chosen = self.target();
    }

    /// Folds or unfolds the project of the selected line.
    pub fn toggle_fold(&mut self) {
        let Some(project) = self.selected_project() else {
            return;
        };
        // A header keeps in mind from which row it was folded.
        let is_row = self.selected_entry().is_some();
        if is_row || self.line_of(&self.chosen) != Some(self.cursor) {
            self.choose();
        }
        if !self.folded.remove(&project) {
            self.folded.insert(project);
        }
        self.apply_filter_and_sort();
    }

    /// Shows the list again after the user changed the filter, the order or a fold.
    pub fn apply_filter_and_sort(&mut self) {
        let shown = self.target();
        self.arrange();
        let line = self.line_of(&self.chosen).or(self.line_of(&shown));
        self.put_cursor(line);
    }

    /// Shows what a scan found. That moves the cursor only if its row is gone.
    pub(super) fn replace_connections(&mut self, conns: Vec<Conn>) {
        let shown = self.target();
        self.conns = conns;
        self.recompute_aggregates();
        self.arrange();
        let chosen = self.line_of(&self.chosen);
        self.put_cursor(self.line_of(&shown).or(chosen));
        // What the user chose is remembered only as long as it is there, but out of view.
        let is_back = chosen.is_some_and(|line| line != self.cursor);
        if is_back || !self.exists(&self.chosen) {
            self.choose();
        }
    }

    fn put_cursor(&mut self, line: Option<usize>) {
        let nearest = || self.cursor.min(self.lines.len().saturating_sub(1));
        self.cursor = self.stop_at(line.unwrap_or_else(nearest));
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

    /// Whether `target` still is on this computer, in view or not.
    fn exists(&self, target: &Option<Target>) -> bool {
        self.conns.iter().any(|c| match target {
            Some(Target::Listener(sockets)) => sockets.iter().any(|old| same_address(c, old)),
            Some(Target::Project(project)) => Project::of(c) == *project,
            None => false,
        })
    }
}
