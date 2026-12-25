//! Programs that Go and Cargo have built.

use std::path::Path;

use super::project::{read_start, LEVELS};
use super::{Launch, Runtime};
use crate::program::Program;

pub fn launch(program: &Program) -> Option<(Runtime, Launch)> {
    let exe = program.exe.as_deref()?;
    if built_by_go(exe) {
        return Some((Runtime::Go, Launch::Framework("Go")));
    }
    if let Some(root) = cargo_root(exe) {
        // A member of a workspace is usually started from its own folder.
        let folder = program.cwd.filter(|cwd| cwd.starts_with(root));
        let launch = Launch::Directory("Rust", folder.unwrap_or(root).into());
        return Some((Runtime::Rust, launch));
    }
    // Cargo can be told to build elsewhere, for all projects.
    if cargo_folder(exe).is_some_and(|folder| folder.join(".fingerprint").is_dir()) {
        return Some((Runtime::Rust, Launch::Framework("Rust")));
    }
    let folder = exe.parent()?;
    let mut above = folder.ancestors().take(LEVELS);
    (above.any(|folder| folder.join("go.mod").is_file()) && is_go(exe))
        .then(|| (Runtime::Go, Launch::Directory("Go", folder.into())))
}

/// `go run` builds `go-build417/b001/exe/name` and keeps it as `ab/ab…-d/name` in
/// its cache. The debugger builds `__debug_bin…` beside the source.
fn built_by_go(exe: &Path) -> bool {
    let parts: Vec<&str> = exe.iter().rev().filter_map(|part| part.to_str()).collect();
    match parts[..] {
        [name, ..] if name.starts_with("__debug_bin") => true,
        [_, "exe", step, work, ..] => step.starts_with('b') && work.starts_with("go-build"),
        [_, entry, shard, ..] => entry.strip_suffix("-d").is_some_and(|hash| {
            shard.len() == 2
                && hash.starts_with(shard)
                && hash.len() == 64
                && hash.chars().all(|c| c.is_ascii_hexdigit())
        }),
        _ => false,
    }
}

/// Whether an executable has Go's build ID, which stands near its start: on Linux in a note,
/// elsewhere as a text.
fn is_go(exe: &Path) -> bool {
    let marks: [&[u8]; 2] = [b"\x04\0\0\0Go\0\0", b"\xff Go build ID: \""];
    read_start(exe, 32 * 1024).is_some_and(|start| {
        let has = |mark: &[u8]| start.windows(mark.len()).any(|bytes| bytes == mark);
        marks.into_iter().any(has)
    })
}

/// The folder `debug` or `release` in which Cargo builds this executable or example.
fn cargo_folder(exe: &Path) -> Option<&Path> {
    let mut folder = exe.parent()?;
    if folder.ends_with("examples") {
        folder = folder.parent()?;
    }
    (folder.ends_with("debug") || folder.ends_with("release")).then_some(folder)
}

/// The folder whose `Cargo.toml` this executable was built from, given
/// `target/debug/name`, `target/<platform>/release/name` or an example.
fn cargo_root(exe: &Path) -> Option<&Path> {
    let target = cargo_folder(exe)?
        .ancestors()
        .skip(1)
        .take(2)
        .find(|folder| folder.ends_with("target"))?;
    target
        .parent()
        .filter(|root| root.join("Cargo.toml").is_file())
}

#[cfg(test)]
mod tests {
    use std::fs;

    use crate::detect::fixture::{probe_program, Fixture};

    #[test]
    fn only_programs_in_a_build_folder_reveal_their_language() {
        let root = Fixture::new();
        root.file("go.mod", "module example.org/api");
        root.file("Cargo.toml", "");
        root.file("jvm/pom.xml", "");
        let hash = "ab".repeat(32);
        for (program, label) in [
            ("tmp/go-build417/b001/exe/api".into(), Some("Go")),
            (format!("cache/ab/{hash}-d/api"), Some("Go")),
            ("cmd/__debug_bin2207".into(), Some("Go")),
            ("tmp/go-build417/b001/api.test".into(), None),
            ("bin/api".into(), None),
            ("target/debug/api".into(), Some("Rust")),
            (
                "target/aarch64-unknown-linux-gnu/release/api (deleted)".into(),
                Some("Rust"),
            ),
            ("target/debug/examples/api".into(), Some("Rust")),
            ("target/debug/deps/api-0f3e".into(), None),
            ("jvm/target/debug/api".into(), None),
        ] {
            let service =
                probe_program("api", Some(&root.0.join(&program)), &["api"], Some(&root.0));
            assert_eq!(service.framework, label, "{program}");
            assert_eq!(service.project_root.is_some(), label.is_some());
        }
    }

    #[test]
    fn go_marks_what_it_builds_and_cargo_the_folder_it_builds_in() {
        let root = Fixture::new();
        root.file("api/go.mod", "module example.org/api");
        let build_id = b"\xff Go build ID: \"a/b/c/d\"\n \xff";
        let note = b"\x04\0\0\0S\0\0\0\x04\0\0\0Go\0\0a/b/c/d";
        let other_note = b"\x04\0\0\0\x14\0\0\0\x03\0\0\0GNU\0";
        for (program, start, mark) in [
            ("api/bin/api", 4096, &build_id[..]),
            ("api/bin/linux", 3968, note),
            ("api/bin/other", 3968, other_note),
            // Only the start of a file is read.
            ("api/bin/late", 1 << 20, build_id),
            ("tools/api", 4096, build_id),
        ] {
            root.file(program, "");
            fs::write(root.0.join(program), [&vec![0; start], mark].concat()).unwrap();
        }
        root.file("builds/debug/.fingerprint/api-0f3e/invoked.timestamp", "");
        root.file("shop/Cargo.toml", "");
        for (program, folder, label, project) in [
            ("api/bin/api", "", Some("Go"), Some("api")),
            ("api/bin/linux", "shop", Some("Go"), Some("api")),
            ("api/bin/other", "api", None, None),
            ("api/bin/late", "api", None, None),
            ("tools/api", "", None, None),
            // The folder says nothing about the project, where Cargo is told to build elsewhere.
            ("builds/debug/api", "shop", Some("Rust"), Some("shop")),
            (
                "builds/debug/examples/api",
                "shop",
                Some("Rust"),
                Some("shop"),
            ),
            ("builds/debug/deps/api-0f3e", "shop", None, None),
            ("builds/api", "shop", None, None),
        ] {
            let (exe, cwd) = (root.0.join(program), root.0.join(folder));
            let service = probe_program("api", Some(&exe), &["api"], Some(&cwd));
            assert_eq!(service.framework, label, "{program}");
            assert_eq!(service.project.as_deref(), project, "{program} in {folder}");
        }
    }
}
