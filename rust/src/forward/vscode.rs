//! VS Code holds the forwards of its remote windows in the process that they share.

use std::ffi::OsString;

use super::Forwards;
use crate::program::Program;

/// Only the environment names what a service of VS Code runs. The first variable is that of
/// newer versions.
const ENTRIES: [&str; 2] = ["VSCODE_ESM_ENTRYPOINT=", "VSCODE_AMD_ENTRYPOINT="];

/// On Linux nothing tells: programs built on Chromium write their title over the
/// arguments and the environment.
pub fn read(program: &Program, environment: impl FnOnce() -> Vec<OsString>) -> Option<Forwards> {
    let is_service = [
        "--type=utility",
        "--utility-sub-type=node.mojom.NodeService",
    ]
    .iter()
    .all(|arg| program.args().contains(arg));
    let is_shared_process = |variable: &OsString| {
        let mut entries = ENTRIES.iter();
        entries
            .find_map(|name| variable.to_str()?.strip_prefix(name))
            .is_some_and(|entry| entry.ends_with("/sharedProcess/sharedProcessMain"))
    };
    (is_service && environment().iter().any(is_shared_process))
        .then(|| Forwards::all("VS Code", None))
}

#[cfg(test)]
mod tests {
    use std::ffi::OsString;

    use crate::forward::read;
    use crate::program::Program;

    const SERVICE: &str = "--type=utility --utility-sub-type=node.mojom.NodeService --lang=en-US";

    #[test]
    fn only_the_shared_process_of_vs_code_forwards() {
        let is_forward = |args: &str, variable: &str| {
            let args: Vec<_> = ["Code Helper (Plugin)"]
                .into_iter()
                .chain(args.split(' '))
                .map(OsString::from)
                .collect();
            let program = Program::new("Code Helper (Plugin)", None, &args, None);
            let environment = || vec!["HOME=/home/dev".into(), variable.into()];
            let forward = read(&program, environment).at([127, 0, 0, 1].into(), 3000, false);
            forward.map(|forward| (forward.kind, forward.target_port))
        };
        for variable in [
            "VSCODE_ESM_ENTRYPOINT=vs/code/electron-utility/sharedProcess/sharedProcessMain",
            "VSCODE_AMD_ENTRYPOINT=vs/code/node/sharedProcess/sharedProcessMain",
        ] {
            assert_eq!(
                is_forward(SERVICE, variable),
                Some(("VS Code", None)),
                "{variable}"
            );
            // The same program in another role, which got the environment of its parent.
            assert_eq!(is_forward("--type=renderer", variable), None);
        }
        for variable in [
            "VSCODE_ESM_ENTRYPOINT=vs/workbench/api/node/extensionHostProcess",
            "VSCODE_ESM_ENTRYPOINT=vs/platform/files/node/watcher/watcherMain",
            "NOTE=vs/code/electron-utility/sharedProcess/sharedProcessMain",
        ] {
            assert_eq!(is_forward(SERVICE, variable), None, "{variable}");
        }
    }

    #[test]
    fn nobody_elses_environment_is_read() {
        let args = ["node", "server.js"].map(OsString::from);
        let program = Program::new("node", None, &args, None);
        read(&program, || panic!("an environment can hold secrets"));
    }
}
