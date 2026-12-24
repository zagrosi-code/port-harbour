//! `kill`: stop the one process behind a port.

use std::collections::BTreeSet;
use std::io::{stderr, stdin, IsTerminal};

use anyhow::Result;
use serde::Serialize;
use serde_json::json;

use super::{complain, printable, say, Outcome};
use crate::scan::{Conn, Scanner};
use crate::terminate::{owns_forward, terminate, KillTarget, FORWARD_NOTICE, TERMINATION_LABEL};

#[derive(Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
enum Reason {
    NothingFound,
    UnknownOwner,
    SeveralOwners,
    OwnerChanged,
    Forward,
    NotConfirmed,
    Failed,
}

#[derive(Serialize)]
struct Owner {
    /// `None` when the system hides the process from this user.
    pid: Option<u32>,
    process: String,
}

impl From<&KillTarget> for Owner {
    fn from(target: &KillTarget) -> Self {
        Self {
            pid: Some(target.pid),
            process: target.name.clone(),
        }
    }
}

/// Why nothing was stopped.
struct Refusal {
    reason: Reason,
    message: String,
    owners: Vec<Owner>,
}

fn refuse<T>(reason: Reason, message: String, owners: Vec<Owner>) -> Result<T, Refusal> {
    Err(Refusal {
        reason,
        message,
        owners,
    })
}

pub fn run(port: u16, yes: bool, json: bool) -> Result<Outcome> {
    let result = stop(port, yes);
    if json {
        let answer = match &result {
            Ok(target) => json!({
                "port": port,
                "signalled": true,
                "owners": [Owner::from(target)],
            }),
            Err(refusal) => json!({
                "port": port,
                "signalled": false,
                "owners": refusal.owners,
                "reason": refusal.reason,
                "message": refusal.message,
            }),
        };
        say(&answer.to_string())?;
    } else {
        match &result {
            Ok(target) => say(&printable(&format!("{TERMINATION_LABEL} → {target}")))?,
            Err(refusal) => complain(&refusal.message),
        }
    }
    Ok(match result {
        Ok(_) => Outcome::Done,
        Err(refusal) if refusal.reason == Reason::NothingFound => Outcome::Nothing,
        Err(_) => Outcome::Refused,
    })
}

fn stop(port: u16, yes: bool) -> Result<KillTarget, Refusal> {
    let mut scanner = Scanner::new();
    let target = only_owner(&mut scanner, port)?;
    if !yes {
        confirm(&target)?;
        // The question can stay open while the port changes hands.
        if only_owner(&mut scanner, port)? != target {
            let message = format!("port {port} has another owner now; nothing was stopped");
            return refuse(Reason::OwnerChanged, message, vec![Owner::from(&target)]);
        }
    }
    match terminate(&target) {
        Ok(()) => Ok(target),
        Err(error) => {
            let message = format!("could not stop {target}: {error:#}");
            refuse(Reason::Failed, message, vec![Owner::from(&target)])
        }
    }
}

/// The process on `port`, if there is exactly one and it may be stopped.
fn only_owner(scanner: &mut Scanner, port: u16) -> Result<KillTarget, Refusal> {
    let conns = match scanner.scan(true) {
        Ok(conns) => conns,
        Err(error) => return refuse(Reason::Failed, format!("{error:#}"), Vec::new()),
    };
    let mut owners: Vec<Owner> = pids_on(&conns, port)
        .into_iter()
        .map(|pid| Owner {
            pid,
            process: pid.map_or("?".into(), |pid| scanner.pid_info(pid).0),
        })
        .collect();
    if owners.len() > 1 {
        let names: Vec<String> = owners
            .iter()
            .map(|Owner { pid, process }| match pid {
                Some(pid) => format!("PID {pid} {process}"),
                None => "a hidden process".into(),
            })
            .collect();
        let message = format!("port {port} has several owners: {}", names.join(", "));
        return refuse(Reason::SeveralOwners, message, owners);
    }
    let Some(owner) = owners.pop() else {
        let message = format!("nothing that this user can see listens on port {port}");
        return refuse(Reason::NothingFound, message, owners);
    };
    let identity = owner
        .pid
        .and_then(|pid| Some((pid, scanner.observed_process_start(pid, &owner.process)?)));
    let Some((pid, start_time)) = identity else {
        let message =
            format!("cannot verify the process on port {port}; it may belong to another user");
        return refuse(Reason::UnknownOwner, message, vec![owner]);
    };
    if owns_forward(&conns, pid) {
        return refuse(Reason::Forward, FORWARD_NOTICE.into(), vec![owner]);
    }
    Ok(KillTarget {
        start_time,
        pid,
        name: owner.process,
        port,
    })
}

/// Everyone on `port`. `None` is a process that the system hides from this user.
fn pids_on(conns: &[Conn], port: u16) -> BTreeSet<Option<u32>> {
    let rows = conns.iter().filter(|c| c.port == port);
    rows.flat_map(|c| {
        let hidden = c.owners.is_empty().then_some(None);
        c.owners.iter().copied().map(Some).chain(hidden)
    })
    .collect()
}

fn confirm(target: &KillTarget) -> Result<(), Refusal> {
    let refuse = |message| refuse(Reason::NotConfirmed, message, vec![Owner::from(target)]);
    if !(stdin().is_terminal() && stderr().is_terminal()) {
        return refuse(format!(
            "nobody can answer here; add --yes to stop {target}"
        ));
    }
    let question = format!("{TERMINATION_LABEL} → {target} on port {}?", target.port);
    eprint!("{} [y/N] ", printable(&question));
    let mut answer = String::new();
    match stdin().read_line(&mut answer) {
        Ok(_) if agrees(&answer) => Ok(()),
        Ok(_) => refuse("nothing was stopped".into()),
        Err(error) => refuse(format!("nothing was stopped: {error}")),
    }
}

fn agrees(answer: &str) -> bool {
    matches!(answer.trim().to_lowercase().as_str(), "y" | "yes")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scan::sample::listener;

    #[test]
    fn everyone_on_a_port_counts_as_an_owner() {
        let row = |port, owners: &[u32]| Conn {
            owners: owners.to_vec(),
            ..listener(port, None, "", "")
        };
        let conns = [row(80, &[9, 7]), row(80, &[9]), row(81, &[4]), row(82, &[])];
        assert_eq!(pids_on(&conns, 80), [Some(7), Some(9)].into());
        assert_eq!(pids_on(&conns, 81), [Some(4)].into());
        assert_eq!(pids_on(&conns, 82), [None].into());
        assert_eq!(pids_on(&conns, 83), [].into());
        let shared = [row(80, &[7]), row(80, &[])];
        assert_eq!(pids_on(&shared, 80), [None, Some(7)].into());
    }

    #[test]
    fn only_a_clear_yes_agrees() {
        assert!(["y\n", " Y\r\n", "yes", "YES\n"].into_iter().all(agrees));
        assert!(!["", "\n", "n\n", "no\n", "yep\n", "y n\n", "kill\n"]
            .into_iter()
            .any(agrees));
    }
}
