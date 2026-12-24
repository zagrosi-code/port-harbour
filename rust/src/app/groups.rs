//! The projects that the list is grouped by.

use std::collections::{BTreeMap, HashSet};
use std::path::{Path, PathBuf};

use super::entries::Entry;
use super::App;
use crate::conn::Conn;

/// A project, known by its folder or else by its name.
#[derive(Clone, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub enum Project {
    Folder(PathBuf),
    Name(String),
    /// Where everything belongs that has no project.
    None,
}

impl Project {
    pub fn of(c: &Conn) -> Self {
        match (&c.identity.project_root, &c.identity.project) {
            (Some(folder), _) => Self::Folder(folder.clone()),
            (None, Some(name)) => Self::Name(name.clone()),
            (None, None) => Self::None,
        }
    }

    pub fn name(&self) -> String {
        match self {
            Self::Folder(folder) => match folder.file_name() {
                Some(name) => name.to_string_lossy().into_owned(),
                None => plain_path(folder),
            },
            Self::Name(name) => name.clone(),
            Self::None => "No project".into(),
        }
    }
}

/// `path` as people write it. Windows puts a prefix before the folders that the scanner
/// finds.
pub fn plain_path(path: &Path) -> String {
    let path = path.to_string_lossy();
    match path.strip_prefix(r"\\?\UNC\") {
        Some(share) => format!(r"\\{share}"),
        None => path.strip_prefix(r"\\?\").unwrap_or(&path).to_owned(),
    }
}

/// A header and what belongs under it.
#[derive(Clone, Debug, PartialEq)]
pub struct Group {
    pub project: Project,
    /// The project's name, or its folder if another project has the same name.
    pub label: String,
    pub entries: Vec<Entry>,
    pub folded: bool,
}

/// What a line of the list shows.
#[derive(Clone, Debug, PartialEq)]
pub enum Line {
    Header(Group),
    Entry(Entry),
}

impl App {
    /// Puts `entries`, which are in order, under the headers of their projects.
    pub(super) fn group(&self, entries: Vec<Entry>) -> Vec<Line> {
        // A filter hides rows, but does not change what a project is called.
        let projects: HashSet<_> = self.conns.iter().map(Project::of).collect();
        let is_shared = |name: &str| projects.iter().filter(|p| p.name() == name).count() > 1;

        let mut groups = BTreeMap::<_, Vec<Entry>>::new();
        for entry in entries {
            let project = Project::of(&self.conns[entry.first]);
            let key = (project.name().to_lowercase(), project);
            groups.entry(key).or_default().push(entry);
        }
        let mut groups: Vec<_> = groups.into_iter().collect();
        if self.sort_reverse {
            groups.reverse();
        }
        groups.sort_by_key(|((_, project), _)| *project == Project::None);

        let mut lines = Vec::new();
        for ((_, project), entries) in groups {
            let name = project.name();
            let label = match &project {
                Project::Folder(folder) if is_shared(&name) => plain_path(folder),
                _ => name,
            };
            let folded = self.folded.contains(&project);
            let rows = if folded { Vec::new() } else { entries.clone() };
            lines.push(Line::Header(Group {
                project,
                label,
                entries,
                folded,
            }));
            lines.extend(rows.into_iter().map(Line::Entry));
        }
        lines
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::conn::sample::listener;

    /// The headers of the list with the ports below them.
    fn outline(app: &App) -> Vec<String> {
        let line = |line: &Line| match line {
            Line::Header(group) => format!("{} {}", group.label, group.entries.len()),
            Line::Entry(entry) => app.conns[entry.first].port.to_string(),
        };
        app.lines.iter().map(line).collect()
    }

    #[test]
    fn projects_come_by_name_and_the_rest_last() {
        let mut app = App::new();
        app.conns = vec![
            listener(5000, Some("/work/tea"), "api", "Express"),
            listener(80, None, "", ""),
            listener(4000, Some("/work/Shop"), "api", "Express"),
            listener(3000, Some("/work/tea"), "storefront", "Next.js"),
            listener(7000, None, "nameless-folder", ""),
        ];
        app.apply_filter_and_sort();
        assert_eq!(
            outline(&app),
            [
                "nameless-folder 1",
                "7000",
                "Shop 1",
                "4000",
                "tea 2",
                "3000",
                "5000",
                "No project 1",
                "80"
            ]
        );
        app.sort_reverse = true;
        app.apply_filter_and_sort();
        assert_eq!(
            outline(&app),
            [
                "tea 2",
                "5000",
                "3000",
                "Shop 1",
                "4000",
                "nameless-folder 1",
                "7000",
                "No project 1",
                "80"
            ]
        );
    }

    #[test]
    fn projects_that_share_a_name_show_their_folders() {
        let mut app = App::new();
        app.conns = vec![
            listener(3000, Some("/home/shop"), "", ""),
            listener(3001, Some("/work/shop"), "", ""),
        ];
        // Also when a filter leaves only one of them.
        for filter in ["", "3001"] {
            app.filter = filter.into();
            app.apply_filter_and_sort();
            assert!(outline(&app).contains(&"/work/shop 1".into()), "{filter}");
        }
        for (path, plain) in [
            (r"\\?\C:\work", r"C:\work"),
            (r"\\?\UNC\server\work", r"\\server\work"),
            ("/work", "/work"),
        ] {
            assert_eq!(plain_path(Path::new(path)), plain);
        }
    }
}
