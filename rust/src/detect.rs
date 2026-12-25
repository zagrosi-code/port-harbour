//! Local process and project evidence for socket ownership.

mod beam;
pub mod container;
mod daemon;
mod dotnet;
#[cfg(test)]
pub mod fixture;
mod java;
mod native;
pub mod node;
mod php;
mod project;
mod python;
mod ruby;
mod source;

use std::path::{Path, PathBuf};

use serde::Serialize;

use crate::program::Program;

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

pub fn detect(program: &Program) -> Identity {
    // Read the launcher's positional arguments only. Later application arguments
    // (including URLs, file names and tokens) cannot establish process identity.
    if let Some(label) = daemon::label(program) {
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
    let Some((runtime, launch)) = launchers.iter().find_map(|launch| launch(program)) else {
        return Identity::default();
    };

    let here = || program.cwd.map(Path::to_path_buf);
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
            let file = own_file(program, runtime, &path);
            let label = label.or_else(|| source::framework(runtime, file.as_deref()?));
            (label, file.and_then(folder))
        }
        Launch::Application(server, path) => {
            let file = own_file(program, runtime, &path);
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

/// The launched file, unless a package brought it along.
fn own_file(program: &Program, runtime: Runtime, path: &Path) -> Option<PathBuf> {
    let path = program.resolve(path)?;
    let mut candidates = vec![path.clone()];
    if runtime == Runtime::Node {
        // Node completes `dist/main` by itself, and ts-node `src/main`.
        let named = |ending: &str| {
            let mut file = path.clone().into_os_string();
            file.push(ending);
            PathBuf::from(file)
        };
        candidates.extend([named(".js"), named(".ts")]);
        candidates.extend(["index.js", "index.ts"].map(|file| path.join(file)));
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
