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
    is_whole: bool,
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
        let words: Vec<_> = args
            .iter()
            .take(256)
            .map(|arg| arg.to_str().filter(|s| s.len() <= 32768))
            .collect();
        let is_whole = args.len() == words.len() && words.iter().all(Option::is_some);
        let words: Vec<&str> = words.into_iter().map(Option::unwrap_or_default).collect();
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
            is_whole,
            cwd,
        }
    }

    /// Whether this is `program`, also under a versioned name such as `python3.12`.
    pub fn runs(&self, program: &str) -> bool {
        self.names.iter().any(|name| unversioned(name) == program)
    }

    /// Whether this is `program`, also as a download that names its version or platform, such
    /// as `cloudflared-linux-amd64`.
    pub fn is_release_of(&self, program: &str) -> bool {
        self.names.iter().any(|name| {
            name.strip_prefix(program).is_some_and(|rest| {
                let mut parts = rest.split(['-', '.', '_']);
                parts.next() == Some("") && parts.all(names_a_platform)
            })
        })
    }

    /// The first argument. Some servers write a title over it.
    pub fn title(&self) -> &'a str {
        self.words.first().copied().unwrap_or_default()
    }

    /// Up to 255 arguments. An empty word can stand for one that is no text.
    pub fn args(&self) -> &[&'a str] {
        self.words.get(1..).unwrap_or_default()
    }

    /// All arguments, for whoever has to know that there is nothing else.
    pub fn whole_args(&self) -> Option<&[&'a str]> {
        self.is_whole.then(|| self.args())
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

/// Whether a part of a name is a system, a processor or a version, such as `amd64`.
fn names_a_platform(part: &str) -> bool {
    let part = part.trim_end_matches(|c: char| c.is_ascii_digit());
    let known = [
        "", "v", "linux", "darwin", "macos", "windows", "win", "amd", "arm", "armhf", "aarch", "x",
    ];
    known.contains(&part)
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

/// The port that a word is.
pub fn port(word: &str) -> Option<u16> {
    word.parse().ok().filter(|&port| port != 0)
}

pub fn basename(path: &str) -> &str {
    path.rsplit(['/', '\\']).next().unwrap_or(path)
}

#[cfg(test)]
mod tests {
    use super::Program;

    #[test]
    fn a_download_can_name_its_version_and_platform() {
        let is_release = |name, program| Program::new(name, None, &[], None).is_release_of(program);
        for name in [
            "tool",
            "tool.exe",
            "tool-linux-amd64",
            "tool-linux-armhf",
            "tool.darwin.arm64",
            "tool_x64.exe",
            "tool-v2.11.0-windows-386.exe",
            "tool.linux.x86_64",
        ] {
            assert!(is_release(name, "tool"), "{name}");
        }
        for name in [
            "toolbox",
            "tool-operator",
            "tool-linux-operator",
            "my-tool",
            "tool2go",
        ] {
            assert!(!is_release(name, "tool"), "{name}");
        }
    }
}
