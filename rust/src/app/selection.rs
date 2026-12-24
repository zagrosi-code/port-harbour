//! The selected row.

use super::App;
use crate::scan::Conn;

impl App {
    pub fn selected_conn(&self) -> Option<&Conn> {
        let i = self.table_state.selected()?;
        let real = self.filtered.get(i)?;
        self.conns.get(*real)
    }

    pub fn cursor_down(&mut self) {
        if self.filtered.is_empty() {
            return;
        }
        let i = self
            .table_state
            .selected()
            .map(|i| (i + 1).min(self.filtered.len() - 1))
            .unwrap_or(0);
        self.table_state.select(Some(i));
    }

    pub fn cursor_up(&mut self) {
        if self.filtered.is_empty() {
            return;
        }
        let i = self
            .table_state
            .selected()
            .map(|i| i.saturating_sub(1))
            .unwrap_or(0);
        self.table_state.select(Some(i));
    }

    pub fn cursor_page(&mut self, delta: isize, page: usize) {
        if self.filtered.is_empty() {
            return;
        }
        let len = self.filtered.len();
        let cur = self.table_state.selected().unwrap_or(0) as isize;
        let next = (cur + delta * page as isize).clamp(0, len as isize - 1) as usize;
        self.table_state.select(Some(next));
    }

    pub fn cursor_home(&mut self) {
        if !self.filtered.is_empty() {
            self.table_state.select(Some(0));
        }
    }
    pub fn cursor_end(&mut self) {
        if !self.filtered.is_empty() {
            self.table_state.select(Some(self.filtered.len() - 1));
        }
    }
}

#[cfg(test)]
mod tests {
    use crate::app::{App, SortKey};
    use crate::scan::sample::listener;

    #[test]
    fn selection_follows_socket_across_sort_changes() {
        let mut app = App::new();
        app.conns = vec![
            listener(80, None, "", ""),
            listener(3000, Some("web"), "site", "Vite"),
        ];
        app.apply_filter_and_sort();
        assert_eq!(app.selected_conn().unwrap().port, 3000);
        app.sort_key = SortKey::Port;
        app.apply_filter_and_sort();
        assert_eq!(app.selected_conn().unwrap().port, 3000);
    }
}
