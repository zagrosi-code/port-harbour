//! Where folders are, and whether two belong to one project. `src/projects.ts` goes by the
//! same rules.

use std::collections::HashMap;
use std::path::{Component, Path, PathBuf, Prefix};
use std::time::{Duration, Instant};
use std::{fs, io};

use super::{read_file, unless_missing};

/// A folder can move, or become a worktree of another repository, while somebody waits or
/// watches.
const FRESH: Duration = Duration::from_secs(60);

/// What Git writes into the files that lead to a repository is one path.
const LONGEST_PATH: u64 = 4096;

/// Where a folder really is, whatever links led to it.
struct Place {
    path: PathBuf,
    /// The repository that a clone shares with all its worktrees.
    repository: Option<PathBuf>,
}

/// The places that a project's folder stands for, and what was compared with them.
pub struct Places {
    pub(super) folder: PathBuf,
    since: Instant,
    /// The folder's own place first. Nothing if they cannot be told.
    places: Option<Vec<Place>>,
    compared: HashMap<PathBuf, Option<bool>>,
}

impl Places {
    pub fn of(folder: PathBuf) -> Self {
        Self {
            since: Instant::now(),
            places: places_of(&folder).ok(),
            compared: HashMap::new(),
            folder,
        }
    }

    /// Whether a project belongs here. Nothing if nobody can tell.
    pub fn has(&mut self, root: &Path) -> Option<bool> {
        if self.since.elapsed() >= FRESH {
            *self = Self::of(std::mem::take(&mut self.folder));
        }
        if let Some(known) = self.compared.get(root) {
            return *known;
        }
        let project = place_of(root).ok();
        let places = self.places.as_ref();
        let is_here = places.zip(project).map(|(places, project)| {
            let mut all = places.iter();
            all.any(|place| place.belongs_to(&project))
        });
        self.compared.insert(root.to_owned(), is_here);
        is_here
    }
}

impl Place {
    /// Whether one lies in the other, or both are trees of one repository.
    fn belongs_to(&self, other: &Self) -> bool {
        self.path.starts_with(&other.path)
            || other.path.starts_with(&self.path)
            || self.repository.is_some() && self.repository == other.repository
    }
}

fn places_of(folder: &Path) -> io::Result<Vec<Place>> {
    let mut places = vec![place_of(folder)?];
    // Some gather their projects in one folder by links. A link that leads nowhere opens
    // none.
    for entry in fs::read_dir(folder)? {
        let entry = entry?;
        if entry.file_type()?.is_symlink() {
            places.extend(place_of(&entry.path()));
        }
    }
    Ok(places)
}

fn place_of(folder: &Path) -> io::Result<Place> {
    let path = folder.canonicalize()?;
    let repository = repository_around(&path)?;
    Ok(Place { path, repository })
}

/// Finds the repository that a folder lies in.
fn repository_around(folder: &Path) -> io::Result<Option<PathBuf>> {
    for tree in folder.ancestors() {
        let git = tree.join(".git");
        let Some(found) = unless_missing(fs::metadata(&git))? else {
            continue;
        };
        if found.is_dir() {
            return git.canonicalize().map(Some);
        }
        // A worktree has a file here that names its own part of the repository, and that
        // part names the whole.
        let own = read_path(&git, "gitdir: ")?;
        let whole = unless_missing(read_path(&own.join("commondir"), ""))?;
        return whole.unwrap_or(own).canonicalize().map(Some);
    }
    Ok(None)
}

/// The path that a small file of Git's holds after its label. A project can come from
/// anywhere, so on Windows, which would sign in there, no path is followed to another drive
/// or computer.
fn read_path(file: &Path, label: &str) -> io::Result<PathBuf> {
    let text = read_file(file, LONGEST_PATH)?;
    let path = text
        .trim()
        .strip_prefix(label)
        .filter(|path| !path.is_empty());
    path.zip(file.parent())
        .map(|(path, folder)| folder.join(path))
        .filter(|target| drive(target) == drive(file))
        .ok_or_else(|| io::ErrorKind::InvalidData.into())
}

/// The drive or the shared folder that a path starts with, in whatever way it is written.
/// Only Windows has them.
fn drive(path: &Path) -> Option<String> {
    let Component::Prefix(prefix) = path.components().next()? else {
        return None;
    };
    let name = match prefix.kind() {
        Prefix::Disk(letter) | Prefix::VerbatimDisk(letter) => char::from(letter).into(),
        Prefix::UNC(server, share) | Prefix::VerbatimUNC(server, share) => {
            Path::new(server).join(share).to_string_lossy().into_owned()
        }
        _ => prefix.as_os_str().to_string_lossy().into_owned(),
    };
    Some(name.to_lowercase())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::detect::fixture::Fixture;

    #[test]
    fn what_changes_is_looked_up_again_after_a_while() {
        let work = Fixture::new();
        work.file("shop/.git/HEAD", "");
        work.file("tool/.git/HEAD", "");
        let tool = work.0.join("tool");
        let mut places = Places::of(work.0.join("shop"));
        assert_eq!(places.has(&tool), Some(false));
        fs::remove_dir_all(tool.join(".git")).unwrap();
        work.file("tool/.git", "gitdir: ../shop/.git");
        assert_eq!(places.has(&tool), Some(false), "not at each question");
        places.since -= FRESH;
        assert_eq!(places.has(&tool), Some(true));
    }

    /// Whether a project belongs to a folder beside it, if its `.git` says this.
    fn has_beside(work: &Fixture, git: &str) -> Option<bool> {
        work.file("tool/.git", git);
        Places::of(work.0.join("shop")).has(&work.0.join("tool"))
    }

    #[test]
    fn a_file_of_git_leads_to_a_repository_or_nowhere() {
        let work = Fixture::new();
        work.file("shop/.git/HEAD", "");
        assert_eq!(has_beside(&work, "gitdir: ../shop/.git\n"), Some(true));
        let long = format!("gitdir: ../shop/.git{}", "/".repeat(4096));
        for git in [
            "",
            "gitdir: ",
            "../shop/.git",
            "gitdir: ../shop/.git\nx",
            &long,
        ] {
            assert_eq!(has_beside(&work, git), None, "{git}");
        }
    }

    #[cfg(unix)]
    #[test]
    fn a_pipe_in_place_of_a_file_is_not_opened() {
        let work = Fixture::new();
        fs::create_dir(work.0.join("tool")).unwrap();
        let mut pipe = std::process::Command::new("mkfifo");
        assert!(pipe
            .arg(work.0.join("tool/.git"))
            .status()
            .unwrap()
            .success());
        assert_eq!(Places::of(work.0.clone()).has(&work.0.join("tool")), None);
    }

    #[cfg(windows)]
    #[test]
    fn no_file_of_git_leads_to_another_computer() {
        let work = Fixture::new();
        for git in [
            r"gitdir: \\evil.invalid\share\tool",
            "gitdir: //evil.invalid/share/tool",
            r"gitdir: \\?\UNC\evil.invalid\share\tool",
        ] {
            assert_eq!(has_beside(&work, git), None, "{git}");
        }
        let drives = [r"c:\work", r"\\?\C:\work"].map(|path| drive(Path::new(path)));
        assert_eq!(drives[0], drives[1]);
        assert_ne!(drives[0], drive(Path::new(r"D:\work")));
        let shares = [r"\\nas\work\x", r"\\?\UNC\NAS\work"].map(|path| drive(Path::new(path)));
        assert_eq!(shares[0], shares[1]);
        assert_ne!(shares[0], drive(Path::new(r"\\nas\other")));
    }
}
