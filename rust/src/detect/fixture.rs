//! Temporary projects for the detection tests.

use std::ffi::OsString;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};

use super::{detect, Identity};
use crate::program::Program;

pub struct Fixture(pub PathBuf);

impl Fixture {
    pub fn new() -> Self {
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

    pub fn file(&self, relative: &str, contents: &str) {
        let file = self.0.join(relative);
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(file, contents).unwrap();
    }

    /// The label of a command line started in this folder.
    pub fn label(&self, command: &str) -> Option<&'static str> {
        let args: Vec<_> = command.split(' ').collect();
        probe(args[0], &args, Some(&self.0)).framework
    }
}

impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

pub fn probe(name: &str, args: &[&str], cwd: Option<&Path>) -> Identity {
    probe_program(name, None, args, cwd)
}

pub fn probe_program(
    name: &str,
    exe: Option<&Path>,
    args: &[&str],
    cwd: Option<&Path>,
) -> Identity {
    let args = args.iter().map(OsString::from).collect::<Vec<_>>();
    detect(&Program::new(name, exe, &args, cwd))
}
