//! What a project expects, for a view that stays open.

use std::path::PathBuf;

use super::{left_out, look, Places, Port, Setting};
use crate::conn::Conn;

/// What a look at a project and at its servers found.
#[derive(Default)]
pub struct Report {
    /// None if nobody expects a port here.
    pub ports: Vec<Port>,
    /// What is wrong with the setting.
    pub fault: Option<String>,
}

/// Follows what the project around a folder expects.
#[derive(Default)]
pub struct Watch {
    start: PathBuf,
    places: Option<Places>,
}

impl Watch {
    pub fn new(start: PathBuf) -> Self {
        Self {
            start,
            places: None,
        }
    }

    pub fn look(&mut self, conns: &[Conn]) -> Report {
        let setting = match Setting::find(&self.start) {
            Ok(Some(setting)) => setting,
            Ok(None) => return Report::default(),
            Err(error) => {
                return Report {
                    fault: Some(format!("{error:#}")),
                    ..Report::default()
                }
            }
        };
        let known = self.places.take();
        let mut places = known
            .filter(|places| places.folder == setting.folder)
            .unwrap_or_else(|| Places::of(setting.folder));
        let ports = look(&setting.ports, &mut places, conns);
        self.places = Some(places);
        Report {
            ports,
            fault: left_out(&setting.faults),
        }
    }
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;
    use crate::conn::sample::listener;
    use crate::detect::fixture::Fixture;

    /// What a look says in one line: a word for each port, and the fault.
    fn told(watch: &mut Watch, conns: &[Conn]) -> String {
        let Report { ports, fault } = watch.look(conns);
        let ports = ports.iter().map(|port| {
            let state: &str = port.state.into();
            format!("{} {state}", port.port)
        });
        ports.chain(fault).collect::<Vec<_>>().join(", ")
    }

    #[test]
    fn each_look_follows_the_files_and_the_servers() {
        let work = Fixture::new();
        work.file("shop/web/index.js", "");
        work.file("tool/package.json", "{}");
        let mut watch = Watch::new(work.0.join("shop/web"));
        let server = |port, folder: &str| {
            let root = work.0.join(folder);
            let mut c = listener(port, root.to_str(), "", "");
            c.pid = Some(7);
            c
        };
        assert_eq!(told(&mut watch, &[]), "", "no file is no fault");

        fs::remove_dir(work.0.join(".git")).unwrap();
        let settings = r#"{"harbour.expectedPorts": {"3000": "Web app", "4000": ""}}"#;
        work.file(".vscode/settings.json", settings);
        assert_eq!(told(&mut watch, &[]), "3000 missing, 4000 missing");
        let conns = [server(3000, "shop"), server(4000, "tool")];
        assert_eq!(told(&mut watch, &conns), "3000 up, 4000 up");

        // A nearer file is about another folder.
        work.file("shop/.vscode/settings.json", settings);
        assert_eq!(told(&mut watch, &conns), "3000 up, 4000 taken");
        work.file("shop/.vscode/settings.json", "{}");
        assert_eq!(told(&mut watch, &conns), "");
        fs::remove_file(work.0.join("shop/.vscode/settings.json")).unwrap();
        assert_eq!(told(&mut watch, &conns), "3000 up, 4000 up");
    }

    #[test]
    fn a_fault_is_told_beside_the_ports_that_make_sense() {
        let work = Fixture::new();
        let mut watch = Watch::new(work.0.clone());
        let mut with = |text| {
            work.file(".vscode/settings.json", text);
            told(&mut watch, &[])
        };
        assert_eq!(
            with(r#"{"harbour.expectedPorts": {"web": "", "80": "Page"}}"#),
            "80 missing, left out of harbour.expectedPorts: \"web\" is not a port"
        );
        let broken = with(r#"{"harbour.expectedPorts": {"80""#);
        assert!(
            broken.ends_with("settings.json is not valid JSON. Open it in VS Code to see where"),
            "{broken}"
        );
        assert_eq!(with(r#"{"harbour.expectedPorts": {}}"#), "");
    }
}
