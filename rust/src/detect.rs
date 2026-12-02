//! Local process and project evidence for socket ownership.

use std::ffi::OsString;
use std::fs;
use std::io::Read;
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
        if name == "node" || name == "nodejs" || is_next_title(name) || name == "ng serve" {
            let title = words.first().copied().unwrap_or(name);
            let launch = if is_next_title(name) || is_next_title(title) {
                Some(Launch::Framework("Next.js"))
            } else if name == "ng serve" || title == "ng serve" {
                Some(Launch::Framework("Angular"))
            } else {
                node_launch(tail)
            };
            (Runtime::Node, launch)
        } else if name
            .strip_prefix("python")
            .is_some_and(|v| v.chars().all(|c| c.is_ascii_digit() || c == '.'))
        {
            (Runtime::Python, python_launch(tail))
        } else if name == "flask" {
            (Runtime::Python, flask_launch(tail))
        } else if name == "django-admin" && tail.first() == Some(&"runserver") {
            (Runtime::Python, Some(Launch::Framework("Django")))
        } else if name == "java" || name == "javaw" {
            (Runtime::Java, java_launch(tail))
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
            let label = label.or_else(|| source_framework(runtime, file.as_deref()?));
            (label, file.and_then(|f| f.parent().map(Path::to_path_buf)))
        }
        None => return Identity::default(),
    };
    let mut identity = Identity {
        framework,
        ..Identity::default()
    };
    if let Some(dir) = origin.filter(|dir| dir.is_absolute()) {
        identify_project(&mut identity, &dir, runtime);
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

fn is_next_title(name: &str) -> bool {
    name == "next-server" || name.starts_with("next-server (v")
}

fn node_launch<'a>(mut args: &[&'a str]) -> Option<Launch<'a>> {
    while let Some((&arg, rest)) = args.split_first() {
        if matches!(
            arg,
            "--require" | "-r" | "--import" | "--loader" | "--experimental-loader"
        ) {
            args = rest.get(1..)?;
        } else if matches!(arg, "-e" | "--eval" | "-p" | "--print" | "-") {
            return None;
        } else if arg.starts_with('-') {
            args = rest;
        } else {
            let normalized = arg.replace('\\', "/");
            let label = [
                ("next/dist/bin/next", "Next.js"),
                ("next/dist/server/lib/start-server.js", "Next.js"),
                ("node_modules/.bin/next", "Next.js"),
                ("vite/bin/vite.js", "Vite"),
                ("node_modules/.bin/vite", "Vite"),
                ("react-scripts/scripts/start.js", "React"),
                ("react-scripts/bin/react-scripts.js", "React"),
                ("node_modules/.bin/react-scripts", "React"),
                ("@angular/cli/bin/ng.js", "Angular"),
                ("node_modules/.bin/ng", "Angular"),
            ]
            .into_iter()
            .find(|(path, _)| {
                normalized == *path
                    || normalized
                        .strip_suffix(path)
                        .is_some_and(|prefix| prefix.ends_with('/'))
            });
            return Some(match label {
                Some((_, label @ ("Next.js" | "Vite"))) => {
                    // Both CLIs accept an explicit application directory as their
                    // first positional argument, optionally after the subcommand.
                    let args = match rest.split_first() {
                        Some((&("dev" | "serve" | "start" | "preview" | "build"), more)) => more,
                        _ => rest,
                    };
                    match args.first().filter(|path| !path.starts_with('-')) {
                        Some(path) => Launch::Directory(label, path),
                        None => Launch::Framework(label),
                    }
                }
                Some((_, label)) => Launch::Framework(label),
                None => Launch::Entry(None, arg),
            });
        }
    }
    None
}

fn python_launch<'a>(args: &[&'a str]) -> Option<Launch<'a>> {
    let pos = args
        .iter()
        .position(|arg| !matches!(*arg, "-u" | "-O" | "-B" | "-E" | "-s" | "-S"))?;
    let (entry, rest) = args[pos..].split_first()?;
    let (entry, rest) = if *entry == "-m" {
        rest.split_first()?
    } else {
        (entry, rest)
    };
    match basename(entry) {
        "manage.py" if rest.first() == Some(&"runserver") => {
            Some(Launch::Entry(Some("Django"), entry))
        }
        "django" | "django-admin" if rest.first() == Some(&"runserver") => {
            Some(Launch::Framework("Django"))
        }
        "flask" => flask_launch(rest),
        script if script.ends_with(".py") => Some(Launch::Entry(None, entry)),
        _ => None,
    }
}

fn flask_launch<'a>(args: &[&'a str]) -> Option<Launch<'a>> {
    let run = args.iter().position(|&arg| arg == "run")?;
    let mut options = args[..run].iter().copied();
    while let Some(option) = options.next() {
        let app = if option == "--app" || option == "-A" {
            options.next()?
        } else if let Some(value) = option.strip_prefix("--app=") {
            value
        } else {
            continue;
        };
        // Flask accepts a file optionally followed by :app or :factory().
        // Preserve a Windows drive's colon when splitting off the object.
        let path = app
            .rsplit_once(':')
            .filter(|(_, attr)| !attr.contains(['/', '\\']))
            .map_or(app, |(path, _)| path);
        if path.ends_with(".py") {
            return Some(Launch::Entry(Some("Flask"), path));
        }
    }
    Some(Launch::Framework("Flask"))
}

fn java_launch<'a>(mut args: &[&'a str]) -> Option<Launch<'a>> {
    let mut spring_classpath = false;
    while let Some((&arg, rest)) = args.split_first() {
        match arg {
            "-jar" => return Some(Launch::Entry(None, rest.first()?)),
            "-cp" | "-classpath" | "--class-path" => {
                let (&classpath, remaining) = rest.split_first()?;
                spring_classpath = classpath.split([':', ';']).any(|entry| {
                    basename(entry)
                        .strip_prefix("spring-boot-")
                        .is_some_and(|s| {
                            s.starts_with(|c: char| c.is_ascii_digit()) && s.ends_with(".jar")
                        })
                });
                args = remaining;
            }
            _ if arg.starts_with('-') => args = rest,
            _ if arg.starts_with("org.springframework.boot.") || spring_classpath => {
                return Some(Launch::Framework("Spring Boot"))
            }
            _ => return None,
        }
    }
    None
}

// Inspect just the launched source file. Sibling programs often share a
// manifest while serving different protocols.
fn source_framework(runtime: Runtime, file: &Path) -> Option<&'static str> {
    if runtime == Runtime::Java {
        return None;
    }
    let mut prefix = Vec::new();
    fs::File::open(file)
        .ok()?
        .take(16 * 1024)
        .read_to_end(&mut prefix)
        .ok()?;
    for line in String::from_utf8_lossy(&prefix).lines().map(str::trim) {
        match runtime {
            Runtime::Node if imports_express(line) => return Some("Express"),
            Runtime::Python => {
                let mut words = line.split_whitespace();
                match (words.next(), words.next(), words.next()) {
                    (Some("from"), Some("flask"), Some("import"))
                    | (Some("import"), Some("flask"), _) => return Some("Flask"),
                    _ => {}
                }
            }
            _ => {}
        }
    }
    None
}

fn imports_express(line: &str) -> bool {
    if line.starts_with("import ") {
        if let Some((_, from)) = line.split_once(" from ") {
            return quoted_express(from.trim_start()).is_some();
        }
    }
    // Recognize a direct require(...) or an initialized binding, without
    // treating quoted descriptions of require(...) as executable imports.
    let expr = if line.starts_with("const ") || line.starts_with("let ") || line.starts_with("var ")
    {
        let Some((_, rhs)) = line.split_once('=') else {
            return false;
        };
        rhs.trim_start()
    } else {
        line
    };
    expr.strip_prefix("require")
        .and_then(|s| s.trim_start().strip_prefix('('))
        .and_then(|s| quoted_express(s.trim_start()))
        .is_some_and(|s| s.trim_start().starts_with(')'))
}

fn quoted_express(text: &str) -> Option<&str> {
    text.strip_prefix("'express'")
        .or_else(|| text.strip_prefix("\"express\""))
}

// Project files are untrusted. Skip symlinks, pipes and oversized manifests and
// cap reads even if a regular file grows between inspection and reading.
fn read_manifest(path: &Path) -> Option<String> {
    const LIMIT: u64 = 128 * 1024;
    let metadata = path.symlink_metadata().ok()?;
    if !metadata.is_file() || metadata.len() > LIMIT {
        return None;
    }
    let mut text = String::new();
    fs::File::open(path)
        .ok()?
        .take(LIMIT + 1)
        .read_to_string(&mut text)
        .ok()?;
    (text.len() as u64 <= LIMIT).then_some(text)
}

fn identify_project(id: &mut Identity, start: &Path, runtime: Runtime) {
    let mut package_dir = None;
    let mut group_dir = None;
    for dir in start
        .ancestors()
        .take(12)
        .take_while(|d| d.parent().is_some())
    {
        let package = read_manifest(&dir.join("package.json"))
            .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
            .filter(|value| value.is_object());
        if package_dir.is_none() {
            if runtime == Runtime::Node {
                if let Some(p) = &package {
                    package_dir = Some(dir);
                    id.project = p["name"]
                        .as_str()
                        .filter(|s| valid_name(s))
                        .map(str::to_owned);
                    let deps = &p["dependencies"];
                    if id.framework == Some("Vite")
                        && (deps["react"].is_string() || p["devDependencies"]["react"].is_string())
                    {
                        id.framework = Some("React (Vite)");
                    }
                }
            } else if runtime == Runtime::Java {
                for build in ["pom.xml", "build.gradle", "build.gradle.kts"] {
                    if let Some(text) = read_manifest(&dir.join(build)) {
                        package_dir = Some(dir);
                        if text.contains("org.springframework.boot") {
                            id.framework = Some("Spring Boot");
                        }
                        break;
                    }
                }
            } else if [
                "pyproject.toml",
                "manage.py",
                "requirements.txt",
                "setup.py",
            ]
            .iter()
            .any(|name| dir.join(name).is_file())
            {
                package_dir = Some(dir);
            }
        }
        if dir.join(".git").exists()
            || dir.join("pnpm-workspace.yaml").is_file()
            || package.as_ref().is_some_and(|p| {
                p["workspaces"].is_array() || p["workspaces"]["packages"].is_array()
            })
        {
            group_dir = Some(dir);
            break;
        }
    }
    if let Some(root) = group_dir.or(package_dir) {
        if id.project.is_none() {
            id.project = package_dir
                .unwrap_or(root)
                .file_name()
                .and_then(|s| s.to_str())
                .filter(|s| valid_name(s))
                .map(str::to_owned);
        }
        // PathBuf serialization requires UTF-8. One unusual local path must
        // never prevent the other sockets from reaching the webview.
        id.project_root = root
            .canonicalize()
            .ok()
            .filter(|p| p.to_str().is_some_and(|s| !s.chars().any(char::is_control)));
    }
}

fn valid_name(s: &str) -> bool {
    !s.trim().is_empty() && s.len() <= 128 && !s.chars().any(char::is_control)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::sync::atomic::{AtomicUsize, Ordering};

    struct Fixture(PathBuf);

    impl Fixture {
        fn new() -> Self {
            static NEXT: AtomicUsize = AtomicUsize::new(0);
            let path = std::env::temp_dir().join(format!(
                "portharbour-detect-{}-{}",
                std::process::id(),
                NEXT.fetch_add(1, Ordering::Relaxed)
            ));
            fs::create_dir(&path).unwrap();
            fs::create_dir(path.join(".git")).unwrap();
            Self(path.canonicalize().unwrap())
        }

        fn file(&self, relative: &str, contents: &str) {
            let file = self.0.join(relative);
            fs::create_dir_all(file.parent().unwrap()).unwrap();
            fs::write(file, contents).unwrap();
        }
    }

    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn probe(name: &str, args: &[&str], cwd: Option<&Path>) -> Identity {
        let args = args.iter().map(OsString::from).collect::<Vec<_>>();
        detect(name, &args, cwd)
    }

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
    fn groups_sibling_services_by_workspace_and_keeps_package_names() {
        let root = Fixture::new();
        root.file(
            "apps/ui/package.json",
            r#"{"name":"@sample/web","dependencies":{"react":"1"}}"#,
        );
        root.file(
            "apps/api/package.json",
            r#"{"name":"api","dependencies":{"express":"5"}}"#,
        );
        root.file("apps/api/server.js", "const app = require('express')();");
        let ui = probe(
            "node",
            &["node", "node_modules/.bin/vite"],
            Some(&root.0.join("apps/ui")),
        );
        let api = probe(
            "node",
            &["node", "server.js"],
            Some(&root.0.join("apps/api")),
        );
        assert_eq!(ui.framework, Some("React (Vite)"));
        assert_eq!(api.framework, Some("Express"));
        assert_eq!(ui.project.as_deref(), Some("@sample/web"));
        assert_eq!(api.project.as_deref(), Some("api"));
        assert_eq!(ui.project_root.as_deref(), Some(root.0.as_path()));
        assert_eq!(api.project_root, ui.project_root);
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
    fn java_jar_uses_project_build_evidence() {
        let root = Fixture::new();
        root.file(
            "build.gradle.kts",
            r#"plugins { id("org.springframework.boot") }"#,
        );
        root.file("build/libs/api.jar", "");
        let service = probe(
            "java",
            &["java", "-jar", "build/libs/api.jar"],
            Some(&root.0),
        );
        assert_eq!(service.framework, Some("Spring Boot"));
        assert_eq!(service.project_root.as_deref(), Some(root.0.as_path()));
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

    #[test]
    fn invalid_manifest_stays_unknown_and_nested_repository_is_a_boundary() {
        let root = Fixture::new();
        root.file(
            "package.json",
            r#"{"name":"outer","dependencies":{"express":"5"}}"#,
        );
        root.file("nested/.git", "gitdir: elsewhere");
        root.file("nested/package.json", "{");
        root.file("nested/server.js", "");
        let service = probe("node", &["node", "nested/server.js"], Some(&root.0));
        assert!(service.framework.is_none());
        assert_eq!(service.project.as_deref(), Some("nested"));
        assert_eq!(
            service.project_root.as_deref(),
            Some(root.0.join("nested").as_path())
        );
    }

    #[test]
    fn sibling_entry_points_need_their_own_framework_evidence() {
        let root = Fixture::new();
        root.file(
            "package.json",
            r#"{"name":"backend","dependencies":{"express":"5"}}"#,
        );
        for (script, contents, expected) in [
            (
                "socket.js",
                "const net = require('node:net'); net.createServer().listen(0);",
                None,
            ),
            (
                "common.cjs",
                "const express = require ( 'express' ); express().listen(0);",
                Some("Express"),
            ),
            (
                "module.mjs",
                "import service from \"express\"; service().listen(0);",
                Some("Express"),
            ),
            (
                "wrapped.js",
                "const app = require('./app'); app.listen(0);",
                None,
            ),
            (
                "comment.js",
                "// const express = require('express');\nconst net = require('net');",
                None,
            ),
            ("other.js", "const docs = \"require('express')\";", None),
        ] {
            root.file(script, contents);
            let service = probe("node", &["node", script], Some(&root.0));
            assert_eq!(service.framework, expected, "{script}");
            assert_eq!(service.project.as_deref(), Some("backend"));
        }
        root.file(
            "apps/site/app.py",
            "from flask import Flask\napp = Flask(__name__)",
        );
        root.file("apps/site/pyproject.toml", "");
        root.file("tools/requirements.txt", "");
        for args in [
            vec!["python", "../apps/site/app.py"],
            vec![
                "python",
                "-m",
                "flask",
                "--app",
                "../apps/site/app.py:app",
                "run",
            ],
            vec!["python", "-m", "flask", "--app=../apps/site/app.py", "run"],
        ] {
            let service = probe("python", &args, Some(&root.0.join("tools")));
            assert_eq!(service.framework, Some("Flask"));
            assert_eq!(service.project.as_deref(), Some("site"));
        }
    }
    #[cfg(target_os = "linux")] // macOS filesystems reject non-UTF-8 names.
    #[test]
    fn non_utf8_path_keeps_snapshot_serializable() {
        use std::os::unix::ffi::OsStringExt;
        let root = Fixture::new();
        let dir = root.0.join(OsString::from_vec(vec![0xff]));
        fs::create_dir(&dir).unwrap();
        fs::create_dir(dir.join(".git")).unwrap();
        let service = probe("node", &["node", "node_modules/.bin/vite"], Some(&dir));
        assert_eq!(service.project_root, None);
        assert_eq!(
            serde_json::to_value(service).unwrap(),
            serde_json::json!({"framework":"Vite"})
        );
    }
}
