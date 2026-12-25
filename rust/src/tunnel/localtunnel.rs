//! The tunnels of localtunnel, a script that Node runs.

use super::address::at;
use super::line::Line;
use super::{Guests, Tunnel};
use crate::detect::node::{self, launchers::leads_to};
use crate::program::{basename, port, Program};

/// `lt --port 3000`. Without `--port`, the environment names it.
pub fn read(program: &Program) -> Option<Tunnel> {
    let (_, args) = node::script(program).filter(|(script, _)| is_own(program, script))?;
    let line = Line::with_letters(
        args,
        &[
            "allow-invalid-cert",
            "help",
            "local-https",
            "print-requests",
            "version",
        ],
        &[],
    );
    let host = line.option(&["l", "local-host", "localHost"]);
    let port = line.option(&["p", "port"]).and_then(port);
    let server = port.and_then(|port| at(host.unwrap_or("localhost"), port));
    // Whoever runs another server decides who gets in there.
    let is_public = line.option(&["h", "host"]).is_none_or(|url| {
        let address = url.rsplit("://").next().unwrap_or_default();
        address.trim_end_matches('/') == "localtunnel.me"
    });
    let guests = if is_public {
        Guests::Anybody
    } else {
        Guests::Unknown
    };
    Some(Tunnel::new("localtunnel", guests, server))
}

/// Whether a script is that of localtunnel. npm links to it as `lt`.
fn is_own(program: &Program, script: &str) -> bool {
    let is_own = |path: &str| leads_to(path, "localtunnel/bin/lt.js");
    let behind = || program.resolve(script)?.canonicalize().ok();
    is_own(script)
        || basename(script) == "lt"
            && behind().is_some_and(|path| path.to_str().is_some_and(is_own))
}
