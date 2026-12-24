//! The interactive terminal view.

use std::time::{Duration, Instant};

use anyhow::Result;
use crossterm::event::{self, Event, KeyEventKind};

use crate::app::App;
use crate::cli::Cli;
use crate::keys::handle_key;
use crate::ui;

pub fn run(cli: Cli) -> Result<()> {
    let mut terminal = ratatui::init();
    let res = event_loop(&mut terminal, cli);
    ratatui::restore();
    if let Err(ref e) = res {
        eprintln!("portharbour error: {e:#}");
    }
    res
}

fn event_loop(terminal: &mut ratatui::DefaultTerminal, cli: Cli) -> Result<()> {
    let mut app = App::new();
    app.interval_ms = cli.interval.max(100);
    app.listening_only = !cli.all;
    app.show_banner = !cli.no_banner;
    app.show_stats = !cli.no_stats;

    app.tick();

    let mut last_tick = Instant::now();

    loop {
        terminal.draw(|f| ui::draw(f, &mut app))?;

        let elapsed = last_tick.elapsed();
        let timeout = Duration::from_millis(app.interval_ms)
            .checked_sub(elapsed)
            .unwrap_or(Duration::ZERO);

        // Platform pollers accept a narrower timeout than the CLI interval.
        // Capping a single wait preserves the requested scan schedule.
        let wait = timeout.clamp(Duration::from_millis(50), Duration::from_secs(86_400));
        if event::poll(wait)? {
            match event::read()? {
                Event::Key(k) if k.kind == KeyEventKind::Press => handle_key(&mut app, k)?,
                Event::Resize(_, _) => {}
                _ => {}
            }
        }

        if last_tick.elapsed() >= Duration::from_millis(app.interval_ms) {
            app.tick();
            last_tick = Instant::now();
        }

        if app.should_quit {
            break;
        }
    }
    Ok(())
}
