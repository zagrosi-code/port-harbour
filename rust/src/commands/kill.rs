//! `kill`: stop the one process behind a port.

use std::collections::BTreeSet;
use std::io::{stderr, stdin, IsTerminal, Write};

use anyhow::{Context, Result};
use serde::Serialize;
use serde_json::json;

use super::{complain, printable, say, Outcome};
use crate::scan::{Conn, Scanner};
use crate::terminate::{owns_forward, terminate, KillTarget, FORWARD_NOTICE, TERMINATION_LABEL};

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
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
    match stop(port, (!yes).then_some(confirm)) {
        Ok(target) => {
            let sent = format!("{TERMINATION_LABEL} → {target}");
            let answer = if json {
                json!({
                    "port": port,
                    "signalled": true,
                    "owners": [Owner::from(&target)],
                })
                .to_string()
            } else {
                printable(&sent)
            };
            // Otherwise a script would take the process for a survivor.
            say(&answer).with_context(|| format!("{sent}, but the answer could not be printed"))?;
            Ok(Outcome::Done)
        }
        Err(refusal) => {
            if json {
                let answer = json!({
                    "port": port,
                    "signalled": false,
                    "owners": refusal.owners,
                    "reason": refusal.reason,
                    "message": refusal.message,
                });
                say(&answer.to_string())?;
            } else {
                complain(&refusal.message);
            }
            Ok(match refusal.reason {
                Reason::NothingFound => Outcome::Nothing,
                _ => Outcome::Refused,
            })
        }
    }
}

fn stop(
    port: u16,
    confirm: Option<impl FnOnce(&KillTarget) -> Result<(), Refusal>>,
) -> Result<KillTarget, Refusal> {
    let mut scanner = Scanner::new();
    let target = only_owner(&mut scanner, port)?;
    if let Some(confirm) = confirm {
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
        let message = format!("nothing that this user can see listens on TCP port {port}");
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

/// Everyone on `port`, once something listens there for TCP. `None` is a process
/// that the system hides from this user.
fn pids_on(conns: &[Conn], port: u16) -> BTreeSet<Option<u32>> {
    let rows = || conns.iter().filter(|c| c.port == port);
    // A UDP row can be a client that only waits for an answer.
    if !rows().any(|c| c.proto == "TCP") {
        return BTreeSet::new();
    }
    rows()
        .flat_map(|c| {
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
    let mut answer = String::new();
    let asked = write!(stderr(), "{} [y/N] ", printable(&question));
    match asked.and_then(|()| stdin().read_line(&mut answer)) {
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
    use std::io::{BufRead, BufReader};
    use std::net::{TcpListener, UdpSocket};
    use std::process::{Command, Stdio};

    use super::*;
    use crate::scan::sample::listener;

    const HOLD: &str = "PORTHARBOUR_TEST_HOLD";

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

        // A browser takes a port like this to ask a server something.
        let datagrams = |port, pid| Conn {
            proto: "UDP",
            ..row(port, &[pid])
        };
        assert_eq!(pids_on(&[datagrams(80, 7)], 80), [].into());
        let both = [row(80, &[7]), datagrams(80, 9), datagrams(81, 7)];
        assert_eq!(pids_on(&both, 80), [Some(7), Some(9)].into());
        assert_eq!(pids_on(&both, 81), [].into());
    }

    /// The process that the next test asks about. It ends with its input.
    #[test]
    fn hold_a_port() {
        if std::env::var_os(HOLD).is_some() {
            let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
            println!("\nport {}", listener.local_addr().unwrap().port());
            stdin().read_line(&mut String::new()).unwrap();
        }
    }

    #[test]
    fn a_port_that_changes_during_the_question_is_left_alone() {
        let mut holder = Command::new(std::env::current_exe().unwrap())
            .args(["hold_a_port", "--nocapture"])
            .env(HOLD, "")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        let port: u16 = BufReader::new(holder.stdout.as_mut().unwrap())
            .lines()
            .find_map(|line| line.unwrap().strip_prefix("port ")?.parse().ok())
            .unwrap();

        let mut datagrams = None;
        let answer = stop(
            port,
            Some(|_: &KillTarget| {
                datagrams = Some(UdpSocket::bind(("127.0.0.1", port)).unwrap());
                Ok(())
            }),
        );
        let reason = answer.err().map(|refusal| refusal.reason);
        assert_eq!(reason, Some(Reason::SeveralOwners));
        assert!(holder.try_wait().unwrap().is_none());
        drop(datagrams);

        let mut next = None;
        let answer = stop(
            port,
            Some(|_: &KillTarget| {
                holder.kill().unwrap();
                holder.wait().unwrap();
                next = Some(TcpListener::bind(("127.0.0.1", port)).unwrap());
                Ok(())
            }),
        );
        let reason = answer.err().map(|refusal| refusal.reason);
        assert_eq!(reason, Some(Reason::OwnerChanged));
    }

    #[test]
    fn only_a_clear_yes_agrees() {
        assert!(["y\n", " Y\r\n", "yes", "YES\n"].into_iter().all(agrees));
        assert!(!["", "\n", "n\n", "no\n", "yep\n", "y n\n", "kill\n"]
            .into_iter()
            .any(agrees));
    }
}
