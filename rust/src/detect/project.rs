//! Project manifests around a launched program.

use std::fs;
use std::io::Read;
use std::path::Path;

use serde_json::Value;

use super::{Identity, Runtime};

/// How many folders above a program can belong to its project.
pub const LEVELS: usize = 12;

// Project files are untrusted. Skip symlinks, pipes and oversized manifests and
// cap reads even if a regular file grows between inspection and reading.
pub fn read_text(path: &Path) -> Option<String> {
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

/// The first bytes of a file.
pub fn read_start(path: &Path, limit: u64) -> Option<Vec<u8>> {
    // Opening a pipe would wait for somebody who writes to it.
    if !path.is_file() {
        return None;
    }
    let mut start = Vec::new();
    let file = fs::File::open(path).ok()?;
    file.take(limit).read_to_end(&mut start).ok()?;
    Some(start)
}

pub fn read_json(path: &Path) -> Option<Value> {
    serde_json::from_str(&read_text(path)?).ok()
}

pub fn identify(id: &mut Identity, start: &Path, runtime: Runtime) {
    let mut package_dir = None;
    let mut group_dir = None;
    for dir in start
        .ancestors()
        .take(LEVELS)
        .take_while(|d| d.parent().is_some())
    {
        let package = read_json(&dir.join("package.json")).filter(Value::is_object);
        if package_dir.is_none() && has_manifest(id, dir, runtime, package.as_ref()) {
            package_dir = Some(dir);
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

/// Whether `dir` holds the program's own manifest. A manifest that says more
/// about the program completes `id`.
fn has_manifest(id: &mut Identity, dir: &Path, runtime: Runtime, package: Option<&Value>) -> bool {
    let has = |names: &[&str]| names.iter().any(|name| dir.join(name).is_file());
    match runtime {
        Runtime::Node | Runtime::Bun | Runtime::Deno => {
            if let Some(package) = package {
                read_package(id, package);
            }
            package.is_some() || runtime == Runtime::Deno && has(&["deno.json", "deno.jsonc"])
        }
        Runtime::Java => ["pom.xml", "build.gradle", "build.gradle.kts"]
            .iter()
            .find_map(|build| read_text(&dir.join(build)))
            .is_some_and(|build| {
                if build.contains("org.springframework.boot") {
                    id.framework = Some("Spring Boot");
                }
                true
            }),
        Runtime::Python => has(&[
            "pyproject.toml",
            "manage.py",
            "requirements.txt",
            "setup.py",
        ]),
        Runtime::Ruby => has(&["Gemfile", "config.ru"]),
        Runtime::Php => has(&["composer.json"]),
        Runtime::Dotnet => fs::read_dir(dir).is_ok_and(|files| {
            files.flatten().any(|file| {
                let path = file.path();
                let kind = path.extension().and_then(|kind| kind.to_str());
                matches!(kind, Some("csproj" | "fsproj" | "vbproj"))
            })
        }),
        Runtime::Beam => has(&["mix.exs"]),
        Runtime::Go => has(&["go.mod"]),
        Runtime::Rust => has(&["Cargo.toml"]),
    }
}

fn read_package(id: &mut Identity, package: &Value) {
    id.project = package["name"]
        .as_str()
        .filter(|s| valid_name(s))
        .map(str::to_owned);
    if id.framework == Some("Vite") {
        if depends_on(package, "@sveltejs/kit") {
            id.framework = Some("SvelteKit");
        } else if depends_on(package, "react") {
            id.framework = Some("React (Vite)");
        }
    }
}

/// Whether the manifest `package` names another package.
pub fn depends_on(package: &Value, name: &str) -> bool {
    package["dependencies"][name].is_string() || package["devDependencies"][name].is_string()
}

fn valid_name(s: &str) -> bool {
    !s.trim().is_empty() && s.len() <= 128 && !s.chars().any(char::is_control)
}

#[cfg(test)]
mod tests {
    use crate::detect::fixture::{probe, Fixture};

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

    #[cfg(target_os = "linux")] // macOS filesystems reject non-UTF-8 names.
    #[test]
    fn non_utf8_path_keeps_snapshot_serializable() {
        use std::ffi::OsString;
        use std::fs;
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

    #[test]
    fn a_vite_project_with_sveltekit_is_named_for_it() {
        let root = Fixture::new();
        for (dependencies, label) in [
            (r#""@sveltejs/kit":"2","svelte":"5""#, "SvelteKit"),
            (r#""svelte":"5""#, "Vite"),
        ] {
            root.file(
                "package.json",
                &format!(r#"{{"name":"site","devDependencies":{{{dependencies}}}}}"#),
            );
            assert_eq!(
                root.label("node node_modules/vite/bin/vite.js dev"),
                Some(label)
            );
        }
        root.file(
            "package.json",
            r#"{"name":"site","devDependencies":{"@sveltejs/kit":"2"}}"#,
        );
        root.file("tools/check.js", "");
        assert_eq!(root.label("node tools/check.js"), None);
    }
}
