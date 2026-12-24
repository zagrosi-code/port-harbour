//! Local process and project evidence for socket ownership.

mod beam;
mod container;
mod daemon;
mod dotnet;
#[cfg(test)]
mod fixture;
mod java;
mod native;
mod node;
mod php;
mod project;
mod python;
mod ruby;
mod source;

use std::ffi::OsString;
use std::path::{Path, PathBuf};

use serde::Serialize;

#[derive(Debug, Default, Clone, PartialEq, Eq, Serialize)]
pub struct Identity {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub framework: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub project: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub project_root: Option<PathBuf>,
}

#[derive(Clone, Copy, PartialEq)]
enum Runtime {
    Node,
    Deno,
    Bun,
    Python,
    Java,
    Ruby,
    Php,
    Dotnet,
    Beam,
    Go,
    Rust,
}

/// What a command line starts.
enum Launch {
    /// A service of its own, whatever folder it was started in.
    Service(&'static str),
    /// A framework that serves the working directory.
    Framework(&'static str),
    /// A framework that serves another directory.
    Directory(&'static str, PathBuf),
    /// A program file, which names the framework when its launcher does not.
    Entry(Option<&'static str>, PathBuf),
    /// A server or runtime with a program file, whose own framework says more.
    Application(&'static str, PathBuf),
}

/// A process as the operating system describes it.
struct Program<'a> {
    /// In lower case, without a path or `.exe`: the executable, then the process
    /// name, which a link or the program itself can change.
    names: Vec<String>,
    exe: Option<PathBuf>,
    words: Vec<&'a str>,
    cwd: Option<&'a Path>,
}

impl<'a> Program<'a> {
    fn new(name: &str, exe: Option<&Path>, args: &'a [OsString], cwd: Option<&'a Path>) -> Self {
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
    fn runs(&self, program: &str) -> bool {
        self.names.iter().any(|name| unversioned(name) == program)
    }

    /// The first argument. Some servers write a title over it.
    fn title(&self) -> &'a str {
        self.words.first().copied().unwrap_or_default()
    }

    fn args(&self) -> &[&'a str] {
        self.words.get(1..).unwrap_or_default()
    }

    fn resolve(&self, path: impl AsRef<Path>) -> Option<PathBuf> {
        resolve(self.cwd, path)
    }

    /// The launched file, unless a package brought it along.
    fn own_file(&self, runtime: Runtime, path: &Path) -> Option<PathBuf> {
        let path = self.resolve(path)?;
        let mut candidates = vec![path.clone()];
        if runtime == Runtime::Node {
            // Node completes `dist/main` by itself.
            let mut named = path.clone().into_os_string();
            named.push(".js");
            candidates.extend([named.into(), path.join("index.js")]);
        }
        let file = candidates.into_iter().find(|file| file.is_file())?;
        file.canonicalize().ok().filter(|file| {
            !file.components().any(|part| {
                matches!(
                    part.as_os_str().to_str(),
                    Some("node_modules" | "site-packages")
                )
            })
        })
    }
}

pub fn detect(name: &str, exe: Option<&Path>, args: &[OsString], cwd: Option<&Path>) -> Identity {
    // Read the launcher's positional arguments only. Later application arguments
    // (including URLs, file names and tokens) cannot establish process identity.
    let program = Program::new(name, exe, args, cwd);
    if let Some(label) = daemon::label(&program) {
        return Identity {
            framework: Some(label),
            ..Identity::default()
        };
    }
    let launchers = [
        node::launch,
        python::launch,
        java::launch,
        ruby::launch,
        php::launch,
        dotnet::launch,
        beam::launch,
        native::launch,
    ];
    let Some((runtime, launch)) = launchers.iter().find_map(|launch| launch(&program)) else {
        return Identity::default();
    };

    let here = || cwd.map(Path::to_path_buf);
    let folder = |file: PathBuf| file.parent().map(Path::to_path_buf);
    let (framework, origin) = match launch {
        Launch::Service(label) => (Some(label), None),
        Launch::Framework(label) => (Some(label), here()),
        Launch::Directory(label, path) => {
            let dir = program
                .resolve(path)
                .and_then(|p| p.canonicalize().ok())
                .filter(|p| p.is_dir());
            (Some(label), dir)
        }
        Launch::Entry(label, path) => {
            let file = program.own_file(runtime, &path);
            let label = label.or_else(|| source::framework(runtime, file.as_deref()?));
            (label, file.and_then(folder))
        }
        Launch::Application(server, path) => {
            let file = program.own_file(runtime, &path);
            let label = file.as_deref().and_then(|f| source::framework(runtime, f));
            (
                Some(label.unwrap_or(server)),
                file.map_or_else(here, folder),
            )
        }
    };
    let mut identity = Identity {
        framework,
        ..Identity::default()
    };
    if let Some(dir) = origin.filter(|dir| dir.is_absolute()) {
        project::identify(&mut identity, &dir, runtime);
    }
    identity
}

/// The container engine that a process belongs to.
pub fn container_engine(name: &str, exe: Option<&Path>, args: &[OsString]) -> Option<&'static str> {
    container::engine(&Program::new(name, exe, args, None))
}

/// Whether a process with this name can belong to a container engine, but only its
/// arguments tell.
pub fn engine_needs_arguments(name: &str) -> bool {
    container::needs_arguments(&plain(name))
}

/// Separates a launcher's own options from the command it starts. A `valued`
/// option takes the next word along, and a `stop` begins the command itself.
fn split_options<'w, 'a>(
    words: &'w [&'a str],
    valued: &[&str],
    stops: &[&str],
) -> (&'w [&'a str], &'w [&'a str]) {
    let mut at = 0;
    while let Some(word) = words.get(at) {
        if !word.starts_with('-') || stops.contains(word) {
            break;
        }
        at += if valued.contains(word) { 2 } else { 1 };
    }
    words.split_at(at.min(words.len()))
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

fn basename(path: &str) -> &str {
    path.rsplit(['/', '\\']).next().unwrap_or(path)
}

#[cfg(test)]
mod tests {
    use super::fixture::{probe, Fixture};
    use super::Identity;

    #[test]
    fn recognizes_server_launchers_without_a_port_or_manifest() {
        for (name, args, expected) in [
            ("postgres", vec!["postgres", "-D", "data"], "PostgreSQL"),
            ("mongod.exe", vec!["mongod.exe"], "MongoDB"),
            ("redis-server", vec!["redis-server *:7231"], "Redis"),
            ("node", vec!["next-server (v16.0.0)"], "Next.js"),
            (
                "node",
                vec!["node", "node_modules/next/dist/bin/next", "dev"],
                "Next.js",
            ),
            (
                "node.exe",
                vec!["node", r"C:\web\node_modules\vite\bin\vite.js"],
                "Vite",
            ),
            (
                "node",
                vec!["node", "node_modules/react-scripts/scripts/start.js"],
                "React",
            ),
            (
                "node",
                vec!["node", "node_modules/@angular/cli/bin/ng.js", "serve"],
                "Angular",
            ),
            (
                "python3.12",
                vec!["python3.12", "manage.py", "runserver"],
                "Django",
            ),
            (
                "Python",
                vec!["python", "-m", "flask", "--app", "api", "run"],
                "Flask",
            ),
            (
                "java",
                vec!["java", "org.springframework.boot.loader.launch.JarLauncher"],
                "Spring Boot",
            ),
        ] {
            assert_eq!(
                probe(name, &args, None).framework,
                Some(expected),
                "{args:?}"
            );
        }
    }

    #[test]
    fn generic_app_dependency_clients_and_positional_text_do_not_identify_servers() {
        let root = Fixture::new();
        root.file(
            "package.json",
            r#"{"name":"sample","dependencies":{"express":"5","next":"16"}}"#,
        );
        for (name, args) in [
            ("postgresql-client", vec!["postgresql-client"]),
            ("redis-cli", vec!["redis-cli"]),
            ("editor", vec!["editor", "node_modules/.bin/vite"]),
            ("node", vec!["node", "-e", "console.log('vite')"]),
            (
                "node",
                vec!["node", "/external/tool.js", "node_modules/.bin/vite"],
            ),
            (
                "python",
                vec!["python", "other.py", "manage.py", "runserver"],
            ),
        ] {
            assert_eq!(
                probe(name, &args, Some(&root.0)),
                Identity::default(),
                "{args:?}"
            );
        }
        let db = probe("mongod", &["mongod"], Some(&root.0));
        assert_eq!(db.framework, Some("MongoDB"));
        assert!(db.project_root.is_none());
    }

    #[test]
    fn resolves_nested_script_owner_from_launch_directory() {
        let root = Fixture::new();
        root.file("package.json", r#"{"name":"repo","workspaces":["apps/*"]}"#);
        root.file(
            "apps/api/package.json",
            r#"{"name":"backend","dependencies":{"express":"5"}}"#,
        );
        root.file("apps/api/server.js", "const app = require('express')();");
        root.file("apps/admin/manage.py", "");
        root.file(
            "apps/web/package.json",
            r#"{"name":"web","dependencies":{"react":"1"}}"#,
        );
        for (args, label) in [
            (
                vec!["node", "node_modules/.bin/vite", "apps/web"],
                "React (Vite)",
            ),
            (
                vec!["node", "node_modules/.bin/next", "dev", "apps/web"],
                "Next.js",
            ),
        ] {
            let web = probe("node", &args, Some(&root.0));
            assert_eq!(web.project.as_deref(), Some("web"));
            assert_eq!(web.framework, Some(label));
        }
        let api = probe("node", &["node", "apps/api/server.js"], Some(&root.0));
        assert_eq!(api.project.as_deref(), Some("backend"));
        let admin = probe(
            "python",
            &["python", "apps/admin/manage.py", "runserver"],
            Some(&root.0),
        );
        assert_eq!(admin.project.as_deref(), Some("admin"));
        assert_eq!(admin.project_root, api.project_root);
    }
}
