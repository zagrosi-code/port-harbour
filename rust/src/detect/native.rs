//! Programs that Go and Cargo have just built.

use std::path::Path;

use super::{Launch, Runtime};
use crate::program::Program;

pub fn launch(program: &Program) -> Option<(Runtime, Launch)> {
    let exe = program.exe.as_deref()?;
    if built_by_go(exe) {
        return Some((Runtime::Go, Launch::Framework("Go")));
    }
    let root = cargo_root(exe)?;
    // A member of a workspace is usually started from its own folder.
    let folder = program.cwd.filter(|cwd| cwd.starts_with(root));
    let launch = Launch::Directory("Rust", folder.unwrap_or(root).into());
    Some((Runtime::Rust, launch))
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

/// The folder whose `Cargo.toml` this executable was built from, given
/// `target/debug/name`, `target/<platform>/release/name` or an example.
fn cargo_root(exe: &Path) -> Option<&Path> {
    let mut folder = exe.parent()?;
    if folder.ends_with("examples") {
        folder = folder.parent()?;
    }
    if !folder.ends_with("debug") && !folder.ends_with("release") {
        return None;
    }
    let target = folder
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
}
