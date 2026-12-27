//! The interactive terminal view.

#[cfg(test)]
mod tests;

use std::time::{Duration, Instant};
use std::{env, io, mem, panic, thread};

use anyhow::{Context, Result};
use crossterm::event::{self, DisableBracketedPaste, EnableBracketedPaste, Event, KeyEventKind};
use crossterm::execute;
use ratatui::backend::Backend;
use ratatui::Terminal;

use crate::app::{App, Part, Show};
use crate::cli::Cli;
use crate::expected::Watch;
use crate::keys::{confirms, denies, handle_key, is_ctrl_c, paste};
use crate::scan::Scanner;
use crate::scans::{Scan, Scans};
use crate::ui;

/// A person leaves more time than this between two keys. Pasted text comes in one go.
const PAUSE: Duration = Duration::from_millis(50);

pub fn run(cli: Cli) -> Result<()> {
    let mut app = App::new();
    app.interval_ms = cli.interval.max(100);
    app.listening_only = !cli.all;
    for (part, is_off) in [(Part::Banner, cli.no_banner), (Part::Totals, cli.no_stats)] {
        if is_off {
            app.parts[part as usize] = Show::Never;
        }
    }
    app.has_colors = wants_colors();
    let mut scans = Scans::start(|| {
        let mut scanner = Scanner::new();
        let mut watch = Watch::new(env::current_dir().unwrap_or_default());
        move |listening_only| Scan::take(&mut scanner, &mut watch, listening_only)
    })
    .context("cannot start the scanner")?;

    let mut terminal = take_screen(ratatui::init);
    mark_pastes(true);
    let res = event_loop(&mut terminal, &mut app, &mut scans, |_, wait| {
        // What is there already was not waited for, even if this computer stands still here.
        if event::poll(Duration::ZERO)? {
            return Ok((Duration::ZERO, Some(event::read()?)));
        }
        let asked = Instant::now();
        let event = event::poll(wait)?.then(event::read).transpose()?;
        Ok((asked.elapsed(), event))
    });
    mark_pastes(false);
    ratatui::restore();
    if let Err(ref e) = res {
        eprintln!("portharbour error: {e:#}");
    }
    res
}

/// Whether the user has not turned colors off for all programs.
pub fn wants_colors() -> bool {
    env::var_os("NO_COLOR").is_none_or(|value| value.is_empty())
}

/// Asks the terminal to say what was pasted, so that no letter of it acts as a key.
fn mark_pastes(on: bool) {
    // crossterm reads the marks on Unix only.
    if cfg!(windows) {
        return;
    }
    // If the terminal is gone, drawing fails too and says so.
    let _ = if on {
        execute!(io::stdout(), EnableBracketedPaste)
    } else {
        execute!(io::stdout(), DisableBracketedPaste)
    };
}

/// Takes the screen with `init`. ratatui gives it back when any thread panics. Only this
/// one may do that: the view goes on without the others, and shows what failed.
fn take_screen<T>(init: impl FnOnce() -> T) -> T {
    let screen = init();
    let give_back = panic::take_hook();
    let view = thread::current().id();
    panic::set_hook(Box::new(move |info| {
        if thread::current().id() == view {
            mark_pastes(false);
            give_back(info);
        }
    }));
    screen
}

/// Draws, and waits for the next key or for something to do. `next` gets the screen as it
/// was just drawn and how long it may wait. It returns how long it did, and what came.
fn event_loop<B: Backend>(
    terminal: &mut Terminal<B>,
    app: &mut App,
    scans: &mut Scans,
    mut next: impl FnMut(&B, Duration) -> io::Result<(Duration, Option<Event>)>,
) -> Result<()> {
    // How long nothing has been typed or pasted, and the last key if it says yes to the stop
    // question. It has to stand alone for that, or it could be a letter of a pasted text.
    let mut quiet = Duration::ZERO;
    let mut yes = None;
    // Whether the keys that come are the rest of a text that has said no.
    let mut is_text = false;
    while !app.should_quit {
        scans.step(app);
        if let Some(news) = app.desktop.news() {
            app.set_toast(news);
        }
        terminal.draw(|f| ui::draw(f, app))?;

        // Platform pollers accept a narrower timeout than the CLI interval.
        // Capping a single wait preserves the requested scan schedule.
        let longest = match yes {
            Some(_) => PAUSE.saturating_sub(quiet),
            None => Duration::from_secs(86_400),
        };
        let wait = scans
            .wait(app)
            .min(app.toast_time_left().unwrap_or(Duration::MAX))
            .min(app.desktop.wait())
            .min(longest);
        let (waited, event) = next(terminal.backend(), wait)?;
        quiet += waited;
        is_text &= quiet < PAUSE;
        match event {
            Some(Event::Key(k)) if k.kind == KeyEventKind::Press => {
                let is_first = mem::take(&mut quiet) >= PAUSE;
                yes = None;
                if is_ctrl_c(k) || (app.confirm_kill.is_none() && !is_text) {
                    handle_key(app, k);
                } else if is_first && confirms(k) {
                    yes = Some(k);
                } else if is_first {
                    handle_key(app, k);
                } else if denies(k) {
                    app.confirm_kill = None;
                    is_text = true;
                }
            }
            Some(Event::Paste(text)) => {
                (quiet, yes) = (Duration::ZERO, None);
                paste(app, &text);
            }
            _ => {}
        }
        if quiet >= PAUSE {
            if let Some(k) = yes.take() {
                handle_key(app, k);
            }
        }
    }
    Ok(())
}
