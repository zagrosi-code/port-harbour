//! The ports that a project expects, and who is at each of them. The extension goes by the
//! same rules in `src/expectedSetting.ts` and `src/expectations.ts`, and the tests of both
//! read `tests/settings.json` and `tests/projects.json`.

mod places;
mod setting;
#[cfg(test)]
mod tests;
mod text;

use std::fs;
use std::io::{self, ErrorKind, Read};
use std::path::Path;

use serde::Serialize;

use crate::conn::Conn;

pub use places::Places;
pub use setting::{left_out, Expected, Setting};

/// It serves AirPlay, by itself on every Mac, and takes 5000 and 7000, where many projects
/// want to be.
const AIRPLAY: &str = "ControlCenter";

/// Who is at an expected port. Of several servers there, the first of these counts.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(into = "&'static str")]
pub enum State {
    /// The project's own server.
    Up,
    /// A server of which nobody can tell whose it is. It may well be the one that is meant.
    Unclear,
    /// Only servers that surely are somebody else's.
    Taken,
    Missing,
}

impl From<State> for &'static str {
    fn from(state: State) -> Self {
        match state {
            State::Up => "up",
            State::Unclear => "unclear",
            State::Taken => "taken",
            State::Missing => "missing",
        }
    }
}

/// An expected port as one scan found it.
#[derive(Clone, Debug, Serialize)]
pub struct Port {
    pub port: u16,
    /// What the project calls it. It can be empty.
    pub name: String,
    pub state: State,
    /// The row of who is there.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub by: Option<Conn>,
}

impl Port {
    /// What people call the server that is there, or nothing if there is none.
    pub fn who(&self) -> Option<String> {
        if self.state == State::Missing {
            return None;
        }
        let names = self.by.as_ref().map(|c| {
            let process = Some(&*c.process).filter(|name| *name != "?");
            let program = c.identity.framework.or(process);
            [program, c.identity.project.as_deref()]
        });
        let known: Vec<_> = names.into_iter().flatten().flatten().collect();
        if known.is_empty() {
            return Some("Unknown program".into());
        }
        Some(known.join(" · "))
    }
}

/// Finds who is at each expected port.
pub fn look(expected: &[Expected], places: &mut Places, conns: &[Conn]) -> Vec<Port> {
    let look_at = |(port, name): &Expected| {
        let listeners = conns.iter().filter(|c| c.is_listener() && c.port == *port);
        let servers = listeners.map(|c| (state_of(c, places), c));
        // The row that knows its framework says most.
        let first = servers.min_by_key(|(state, c)| {
            let is_vague = c.identity.framework.is_none();
            (*state, is_vague, c.pid)
        });
        Port {
            port: *port,
            name: name.clone(),
            state: first.map_or(State::Missing, |(state, _)| state),
            by: first.map(|(_, c)| c.clone()),
        }
    };
    expected.iter().map(look_at).collect()
}

/// How many of the ports have a server. One of which nobody can tell may well be it.
pub fn count_present(ports: &[Port]) -> usize {
    let is_present = |port: &&Port| matches!(port.state, State::Up | State::Unclear);
    ports.iter().filter(is_present).count()
}

fn state_of(c: &Conn, places: &mut Places) -> State {
    let root = c.identity.project_root.as_deref();
    if c.process == AIRPLAY && root.is_none() {
        return State::Taken;
    }
    // Only Docker knows whose a container is, and the scanner does not ask it.
    let may_be_container = c.pid.is_none() || c.container_engine.is_some();
    let root = root.filter(|_| !may_be_container);
    match root.and_then(|root| places.has(root)) {
        Some(true) => State::Up,
        // A forward may lead to just what the project needs, whoever has opened it.
        Some(false) if c.forward.is_none() => State::Taken,
        _ => State::Unclear,
    }
}

/// What a file says, if it is a text of at most `limit` bytes. It can be a stranger's.
fn read_file(file: &Path, limit: u64) -> io::Result<String> {
    let refuse = |why: String| Err(io::Error::new(ErrorKind::InvalidData, why));
    // Opening a pipe would wait for somebody who writes to it.
    if !fs::metadata(file)?.is_file() {
        return refuse("it is not a file".into());
    }
    let mut bytes = Vec::new();
    let file = fs::File::open(file)?;
    file.take(limit + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > limit {
        return refuse(format!("it is larger than {} KB", limit / 1024));
    }
    String::from_utf8(bytes).or_else(|_| refuse("it is not written in UTF-8".into()))
}

/// What may be missing. Any other error means that nobody can tell.
fn unless_missing<T>(look: io::Result<T>) -> io::Result<Option<T>> {
    match look {
        Ok(found) => Ok(Some(found)),
        Err(error) if is_missing(&error) => Ok(None),
        Err(error) => Err(error),
    }
}

fn is_missing(error: &io::Error) -> bool {
    matches!(error.kind(), ErrorKind::NotFound | ErrorKind::NotADirectory)
}
