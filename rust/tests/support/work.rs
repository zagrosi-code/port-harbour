//! Projects that expect some ports, and servers of theirs.

use std::path::PathBuf;
use std::process::{Command, Output};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::thread::sleep;
use std::time::{Duration, Instant};
use std::{env, fs, process};

use serde_json::{json, Value};

use super::commands::SECRET;
use super::start::start;
use super::support::server::{Program, Server, SERVE};

/// A folder for the projects of one test.
pub struct Work(PathBuf);

impl Work {
    pub fn new() -> Self {
        static NEXT: AtomicUsize = AtomicUsize::new(0);
        let number = NEXT.fetch_add(1, Ordering::Relaxed);
        let name = format!("portharbour-check-{}-{number}", process::id());
        // The scanner's own repository lies around the folder for test programs.
        let folder = env::temp_dir().join(name);
        fs::create_dir(&folder).unwrap();
        Self(folder)
    }

    pub fn at(&self, name: &str) -> PathBuf {
        self.0.join(name)
    }

    pub fn file(&self, name: &str, bytes: impl AsRef<[u8]>) {
        let file = self.at(name);
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(file, bytes).unwrap();
    }

    pub fn settings(&self, project: &str, bytes: impl AsRef<[u8]>) {
        self.file(&format!("{project}/.vscode/settings.json"), bytes);
    }

    /// Lets a project expect these ports.
    pub fn expect(&self, project: &str, ports: &[(u16, &str)]) {
        let ports = ports.iter().map(|(port, name)| (port.to_string(), *name));
        let settings = json!({ "harbour.expectedPorts": Value::from_iter(ports) });
        self.settings(project, settings.to_string());
    }

    /// Starts a server of a project on `port` or, for 0, on a free one.
    pub fn serve(&self, project: &str, port: u16) -> Server {
        let manifest = json!({ "name": project }).to_string();
        self.file(&format!("{project}/package.json"), manifest);
        // What this program needs as an argument stands where Node has its script.
        self.file(&format!("{project}/{SERVE}.js"), "require('express')");
        let program = Program::named("node");
        let mut command = Command::new(&program.path);
        command.args([SERVE, "--skip", SECRET]);
        command.current_dir(self.at(project));
        let mut server = Server::launch(program, command, port);
        server.wait_for_port();
        server
    }

    /// Runs `check` for a folder. It has to end soon.
    pub fn check(&self, folder: &str, more: &[&str]) -> Output {
        let folder = self.at(folder);
        let args = [&["check", folder.to_str().unwrap()], more].concat();
        let mut command = start(&args);
        let end = Instant::now() + Duration::from_secs(20);
        while command.try_wait().unwrap().is_none() {
            if Instant::now() > end {
                command.kill().unwrap();
                command.wait().unwrap();
                panic!("{args:?} did not end");
            }
            sleep(Duration::from_millis(20));
        }
        command.wait_with_output().unwrap()
    }
}

impl Drop for Work {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}
