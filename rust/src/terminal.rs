//! The interactive terminal view.

#[cfg(test)]
mod tests;

use std::time::Duration;
use std::{io, panic, thread};

use anyhow::{Context, Result};
use crossterm::event::{self, DisableBracketedPaste, EnableBracketedPaste, Event, KeyEventKind};
use crossterm::execute;
use ratatui::backend::Backend;
use ratatui::Terminal;

use crate::app::{App, Part, Show};
use crate::cli::Cli;
use crate::keys::{handle_key, is_ctrl_c, paste};
use crate::scan::Scanner;
use crate::scans::{Scan, Scans};
use crate::ui;

/// Who reads a question needs longer than this to answer it.
const BREATH: Duration = Duration::from_millis(50);

pub fn run(cli: Cli) -> Result<()> {
    let mut app = App::new();
    app.interval_ms = cli.interval.max(100);
    app.listening_only = !cli.all;
    for (part, is_off) in [(Part::Banner, cli.no_banner), (Part::Totals, cli.no_stats)] {
        if is_off {
            app.parts[part as usize] = Show::Never;
        }
    }
    app.has_colors = std::env::var_os("NO_COLOR").is_none_or(|value| value.is_empty());
    let mut scans = Scans::start(|| {
        let mut scanner = Scanner::new();
        move |listening_only| Scan::take(&mut scanner, listening_only)
    })
    .context("cannot start the scanner")?;

    let mut terminal = ratatui::init();
    keep_the_screen();
    mark_pastes(true);
    let res = event_loop(&mut terminal, &mut app, &mut scans, |_, wait| {
        Ok(if event::poll(wait)? {
            Some(event::read()?)
        } else {
            None
        })
    });
    mark_pastes(false);
    ratatui::restore();
    if let Err(ref e) = res {
        eprintln!("portharbour error: {e:#}");
    }
    res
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

/// ratatui gives the screen back when any thread panics. Only this one may do that:
/// the view goes on without the others, and shows what failed.
fn keep_the_screen() {
    let give_back = panic::take_hook();
    let view = thread::current().id();
    panic::set_hook(Box::new(move |info| {
        if thread::current().id() == view {
            mark_pastes(false);
            give_back(info);
        }
    }));
}

/// Draws, and waits for the next key or for something to do. `next` gets the screen
/// as it was just drawn and how long it may wait.
fn event_loop<B: Backend>(
    terminal: &mut Terminal<B>,
    app: &mut App,
    scans: &mut Scans,
    mut next: impl FnMut(&B, Duration) -> io::Result<Option<Event>>,
) -> Result<()> {
    while !app.should_quit {
        scans.step(app);
        if let Some(failure) = app.desktop.failure() {
            app.set_toast(failure);
        }
        terminal.draw(|f| ui::draw(f, app))?;

        // Platform pollers accept a narrower timeout than the CLI interval.
        // Capping a single wait preserves the requested scan schedule.
        let wait = scans
            .wait(app)
            .min(app.toast_time_left().unwrap_or(Duration::MAX))
            .min(app.desktop.wait())
            .min(Duration::from_secs(86_400));
        match next(terminal.backend(), wait)? {
            Some(Event::Key(k)) if k.kind == KeyEventKind::Press => {
                let was_asked = app.confirm_kill.is_some();
                handle_key(app, k);
                if app.confirm_kill.is_some() && !was_asked {
                    // What came before the question is in view does not answer it.
                    loop {
                        match next(terminal.backend(), BREATH)? {
                            Some(Event::Key(k)) if is_ctrl_c(k) => break handle_key(app, k),
                            Some(_) => {}
                            None => break,
                        }
                    }
                }
            }
            Some(Event::Paste(text)) => paste(app, &text),
            _ => {}
        }
    }
    Ok(())
}
