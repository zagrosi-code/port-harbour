//! `check`: whether the ports that a project expects have their servers.

use std::io::{stdout, IsTerminal};
use std::path::Path;
use std::time::{Duration, Instant};

use anyhow::{bail, ensure, Context, Result};
use serde_json::json;

use super::wait::answers;
use super::{align, complain, join, keep_looking, printable, say, Outcome};
use crate::app::plain_path;
use crate::expected::{count_present, left_out, look, Places, Port, Setting, State};
use crate::scan::Scanner;
use crate::terminal::wants_colors;

/// Between two looks. Each one keeps the processor busy for a moment.
const PAUSE: Duration = Duration::from_millis(500);

const SUGGEST: &str = "\"Port Harbour: Suggest Expected Ports…\" in VS Code";

pub fn run(folder: &Path, wait: Option<Duration>, json: bool) -> Result<Outcome> {
    let setting = setting_of(folder)?;
    if let Some(faults) = left_out(&setting.faults).filter(|_| !json) {
        complain(&faults);
    }
    let started = Instant::now();
    let mut scanner = Scanner::new();
    let mut places = Places::of(setting.folder);
    let mut scan = || Ok(look(&setting.ports, &mut places, &scanner.scan(true)?));
    let (ports, is_late) = keep_looking(wait.unwrap_or_default(), PAUSE, || {
        let ports = with_hidden(&mut scan, answers)?;
        let is_done = ports.iter().all(|port| port.state != State::Missing);
        Ok((ports, is_done))
    })?;
    let present = count_present(&ports);
    if json {
        let answer = json!({
            "settings": plain_path(&setting.file),
            "expected": ports.len(),
            "present": present,
            "timed_out": is_late && wait.is_some(),
            "waited_ms": wait.map_or(0, |_| started.elapsed().as_millis() as u64),
            "left_out": setting.faults,
            "ports": ports,
        });
        say(&answer.to_string())?;
    } else {
        say(&table(&ports, has_colors()))?;
    }
    Ok(if present == ports.len() {
        Outcome::Done
    } else {
        Outcome::Nothing
    })
}

/// What the project around a folder expects, which is one port at least.
fn setting_of(folder: &Path) -> Result<Setting> {
    let name = plain_path(folder);
    let start = folder
        .canonicalize()
        .with_context(|| format!("cannot open {name}"))?;
    ensure!(start.is_dir(), "{name} is not a folder");
    let Some(setting) = Setting::find(&start)? else {
        let start = plain_path(&start);
        bail!("no .vscode/settings.json in {start} or above it. {SUGGEST} makes one");
    };
    if setting.ports.is_empty() {
        let file = plain_path(&setting.file);
        match left_out(&setting.faults) {
            Some(faults) => bail!("{file} expects no port; {faults}"),
            None => bail!("{file} expects no port. {SUGGEST} finds them"),
        }
    }
    Ok(setting)
}

/// Looks with `scan`, and asks each port that seems to be missing: macOS does not show the
/// servers of other users.
fn with_hidden(
    mut scan: impl FnMut() -> Result<Vec<Port>>,
    answers: impl Fn(u16) -> Option<bool>,
) -> Result<Vec<Port>> {
    let mut ports = scan()?;
    let missing = ports.iter().filter(|port| port.state == State::Missing);
    let hidden: Vec<_> = missing
        .map(|port| port.port)
        .filter(|port| answers(*port) == Some(true))
        .collect();
    if hidden.is_empty() {
        return Ok(ports);
    }
    // It may have come after the first look.
    ports = scan()?;
    for port in &mut ports {
        if port.state == State::Missing && hidden.contains(&port.port) {
            port.state = State::Unclear;
        }
    }
    Ok(ports)
}

/// Whether stdout is a terminal that shows colors.
fn has_colors() -> bool {
    #[cfg(windows)]
    let is_able = crossterm::ansi_support::supports_ansi;
    #[cfg(not(windows))]
    let is_able = || true;
    stdout().is_terminal() && wants_colors() && is_able()
}

fn table(ports: &[Port], has_colors: bool) -> String {
    let unknown = || "-".to_owned();
    let row = |port: &Port| {
        let name = Some(port.name.clone()).filter(|name| !name.is_empty());
        [
            port.port.to_string(),
            <&str>::from(port.state).into(),
            name.unwrap_or_else(unknown),
            port.who().unwrap_or_else(unknown),
        ]
        .map(|cell| printable(&cell))
    };
    let mut rows: Vec<_> = ports.iter().map(row).collect();
    align(&mut rows);
    if has_colors {
        for ([_, state, ..], port) in rows.iter_mut().zip(ports) {
            let color = match port.state {
                State::Up => 32,
                State::Unclear => 36,
                State::Taken => 33,
                State::Missing => 31,
            };
            *state = format!("\u{1b}[{color}m{state}\u{1b}[0m");
        }
    }
    join(&rows)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::conn::sample::listener;

    fn port(port: u16, name: &str, state: State) -> Port {
        let has_server = state != State::Missing;
        Port {
            port,
            name: name.into(),
            state,
            by: has_server.then(|| listener(port, None, "shop", "Vite")),
        }
    }

    #[test]
    fn only_a_terminal_gets_colors() {
        let mut ports = [
            port(80, "", State::Missing),
            port(3000, "Web app", State::Up),
            port(5432, "Database", State::Taken),
            port(8080, "API", State::Unclear),
        ];
        let evil = ports[3].by.as_mut().unwrap();
        (evil.identity.framework, evil.process) = (None, "evil\u{1b}[2J".into());
        evil.identity.project = None;
        let expected = "
80    missing  -         -
3000  up       Web app   Vite · shop
5432  taken    Database  Vite · shop
8080  unclear  API       evil\u{fffd}[2J";
        assert_eq!(table(&ports, false), expected[1..]);
        let colorful = table(&ports, true);
        let lines: Vec<_> = colorful.lines().collect();
        assert_eq!(lines[0], "80    \u{1b}[31mmissing\u{1b}[0m  -         -");
        assert_eq!(
            lines[1],
            "3000  \u{1b}[32mup     \u{1b}[0m  Web app   Vite · shop"
        );
        assert!(lines[2].contains("\u{1b}[33mtaken  \u{1b}[0m"));
        assert!(lines[3].contains("\u{1b}[36munclear\u{1b}[0m"));
    }

    #[test]
    fn a_server_that_the_system_hides_is_there_all_the_same() {
        let looks = [
            vec![State::Missing, State::Missing, State::Missing, State::Up],
            // One of them was only late.
            vec![State::Up, State::Missing, State::Missing, State::Up],
        ];
        let mut looks = looks.into_iter();
        let scan = || {
            let states = looks.next().unwrap().into_iter();
            Ok((3000..)
                .zip(states)
                .map(|(number, state)| port(number, "", state))
                .collect())
        };
        let ports = with_hidden(scan, |port| match port {
            3000 | 3001 => Some(true),
            3002 => None,
            _ => panic!("{port} is there already"),
        });
        let ports = ports.unwrap();
        let states: Vec<_> = ports.iter().map(|port| port.state).collect();
        let expected = [State::Up, State::Unclear, State::Missing, State::Up];
        assert_eq!(states, expected);
        assert_eq!(ports[1].who().unwrap(), "Unknown program");
    }

    #[test]
    fn a_look_that_shows_nothing_new_is_not_repeated() {
        let mut looks = 0;
        let ports = with_hidden(
            || {
                looks += 1;
                Ok(vec![port(3000, "", State::Missing)])
            },
            |_| Some(false),
        );
        assert_eq!(ports.unwrap()[0].state, State::Missing);
        assert_eq!(looks, 1);
    }
}
