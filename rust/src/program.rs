//! What the operating system tells of a process.

use std::ffi::OsString;
use std::path::{Path, PathBuf};

use sysinfo::Process;

/// A process as the operating system describes it.
pub struct Program<'a> {
    /// In lower case, without a path or `.exe`: the executable, then the process
    /// name, which a link or the program itself can change.
    pub names: Vec<String>,
    pub exe: Option<PathBuf>,
    words: Vec<&'a str>,
    pub cwd: Option<&'a Path>,
}

impl<'a> Program<'a> {
    pub fn of(process: &'a Process) -> Self {
        let name = process.name().to_string_lossy();
        Self::new(&name, process.exe(), process.cmd(), process.cwd())
    }

    pub fn new(
        name: &str,
        exe: Option<&Path>,
        args: &'a [OsString],
        cwd: Option<&'a Path>,
    ) -> Self {
        let words: Vec<&str> = args
            .iter()
            .take(256)
            .map(|arg| arg.to_str().filter(|s| s.len() <= 32768).unwrap_or(""))
            .collect();
        let exe = exe
            .and_then(Path::to_str)
            // Linux marks an executable that was replaced while it runs.
            .map(|path| path.strip_suffix(" (deleted)").unwrap_or(path))
            .filter(|path| !path.is_empty());
        let mut names = vec![plain(name)];
        match exe {
            Some(path) => names.insert(0, plain(path)),
            // The system hides another user's executable, but not its arguments.
            None => names.extend(words.first().map(|word| plain(word))),
        }
        Self {
            names,
            exe: exe.map(|path| resolve(cwd, path).unwrap_or_else(|| path.into())),
            words,
            cwd,
        }
    }

    /// Whether this is `program`, also under a versioned name such as `python3.12`.
    pub fn runs(&self, program: &str) -> bool {
        self.names.iter().any(|name| unversioned(name) == program)
    }

    /// The first argument. Some servers write a title over it.
    pub fn title(&self) -> &'a str {
        self.words.first().copied().unwrap_or_default()
    }

    pub fn args(&self) -> &[&'a str] {
        self.words.get(1..).unwrap_or_default()
    }

    pub fn resolve(&self, path: impl AsRef<Path>) -> Option<PathBuf> {
        resolve(self.cwd, path)
    }
}

fn resolve(cwd: Option<&Path>, path: impl AsRef<Path>) -> Option<PathBuf> {
    let path = path.as_ref();
    if path.as_os_str().is_empty() {
        None
    } else if path.is_absolute() {
        Some(path.to_owned())
    } else {
        cwd.map(|d| d.join(path))
    }
}

/// A program's name without its path, capitals and `.exe`.
pub fn plain(path: &str) -> String {
    let name = basename(path).to_ascii_lowercase();
    name.strip_suffix(".exe").unwrap_or(&name).to_owned()
}

/// A program's name without the version behind it, as in `python3.12`.
pub fn unversioned(name: &str) -> &str {
    name.trim_end_matches(|c: char| c.is_ascii_digit() || matches!(c, '.' | '-'))
}

pub fn basename(path: &str) -> &str {
    path.rsplit(['/', '\\']).next().unwrap_or(path)
}
