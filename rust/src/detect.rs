//! Local process and project evidence for socket ownership.

#[cfg(test)]
mod fixture;
mod java;
mod node;
mod project;
mod python;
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
    Python,
    Java,
}

enum Launch<'a> {
    Framework(&'static str),
    Directory(&'static str, &'a str),
    Entry(Option<&'static str>, &'a str),
}

pub fn detect(name: &str, args: &[OsString], cwd: Option<&Path>) -> Identity {
    let name = basename(name).to_ascii_lowercase();
    let name = name.strip_suffix(".exe").unwrap_or(&name);
    let database = match name {
        "postgres" | "postmaster" => Some("PostgreSQL"),
        "mongod" | "mongos" => Some("MongoDB"),
        "redis-server" => Some("Redis"),
        _ => None,
    };
    if database.is_some() {
        return Identity {
            framework: database,
            ..Identity::default()
        };
    }

    // Read the launcher's positional arguments only. Later application arguments
    // (including URLs, file names and tokens) cannot establish process identity.
    let words: Vec<&str> = args
        .iter()
        .take(64)
        .map(|arg| arg.to_str().filter(|s| s.len() <= 32768).unwrap_or(""))
        .collect();
    let tail = words.get(1..).unwrap_or_default();
    let (runtime, launch) =
        if name == "node" || name == "nodejs" || node::is_next_title(name) || name == "ng serve" {
            let title = words.first().copied().unwrap_or(name);
            let launch = if node::is_next_title(name) || node::is_next_title(title) {
                Some(Launch::Framework("Next.js"))
            } else if name == "ng serve" || title == "ng serve" {
                Some(Launch::Framework("Angular"))
            } else {
                node::launch(tail)
            };
            (Runtime::Node, launch)
        } else if name
            .strip_prefix("python")
            .is_some_and(|v| v.chars().all(|c| c.is_ascii_digit() || c == '.'))
        {
            (Runtime::Python, python::launch(tail))
        } else if name == "flask" {
            (Runtime::Python, python::flask(tail))
        } else if name == "django-admin" && tail.first() == Some(&"runserver") {
            (Runtime::Python, Some(Launch::Framework("Django")))
        } else if name == "java" || name == "javaw" {
            (Runtime::Java, java::launch(tail))
        } else {
            return Identity::default();
        };

    let (framework, origin) = match launch {
        Some(Launch::Framework(label)) => (Some(label), cwd.map(Path::to_path_buf)),
        Some(Launch::Directory(label, path)) => {
            let dir = resolve(cwd, path)
                .and_then(|p| p.canonicalize().ok())
                .filter(|p| p.is_dir());
            (Some(label), dir)
        }
        Some(Launch::Entry(label, script)) => {
            let file = resolve(cwd, script)
                .and_then(|f| f.canonicalize().ok())
                .filter(|f| {
                    f.is_file()
                        && !f.components().any(|part| {
                            matches!(
                                part.as_os_str().to_str(),
                                Some("node_modules" | "site-packages")
                            )
                        })
                });
            let label = label.or_else(|| source::framework(runtime, file.as_deref()?));
            (label, file.and_then(|f| f.parent().map(Path::to_path_buf)))
        }
        None => return Identity::default(),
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

fn resolve(cwd: Option<&Path>, path: &str) -> Option<PathBuf> {
    let path = Path::new(path);
    if path.is_absolute() {
        Some(path.to_owned())
    } else {
        cwd.map(|d| d.join(path))
    }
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
