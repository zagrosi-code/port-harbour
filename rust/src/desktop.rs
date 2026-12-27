//! The desktop around the terminal: it opens pages and folders, and keeps what was
//! copied. Nothing here holds up the view.

mod clipboard;
mod osc52;

use std::fmt;
use std::io::{self, ErrorKind, Write};
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::mpsc::{channel, Receiver, Sender, TryRecvError};
use std::thread;
use std::time::{Duration, Instant};

use crate::app::plain_path;
use clipboard::{Clipboard, Outcome};

/// Something that a program of the desktop shows.
pub enum Sight {
    Page(String),
    Folder(PathBuf),
}

impl fmt::Display for Sight {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        match self {
            Self::Page(url) => f.write_str(url),
            Self::Folder(folder) => f.write_str(&plain_path(folder)),
        }
    }
}

/// How long a program may take to say that it cannot open something. One that ends later
/// has shown it.
const PATIENCE: Duration = Duration::from_secs(10);

pub struct Desktop {
    /// Why nobody would see what opens here.
    pub obstacle: Option<&'static str>,
    /// Why nothing can be copied here.
    pub no_clipboard: Option<&'static str>,
    /// Takes the copies over SSH. Its computer is the one that the user sits at.
    terminal: Option<Box<dyn Write>>,
    opener: fn(&Sight) -> Command,
    /// Why something did not open.
    failures: (Sender<String>, Receiver<String>),
    clipboard: Option<Clipboard>,
    /// The last text for it, until something is known about that.
    copying: Option<Copying>,
    /// Since when there may be news.
    started: Option<Instant>,
}

struct Copying {
    text: String,
    since: Instant,
    outcome: Receiver<Outcome>,
    /// What to tell when the text is there.
    success: String,
}

impl Desktop {
    pub fn new() -> Self {
        let is_set = |name: &str| std::env::var_os(name).is_some_and(|value| !value.is_empty());
        // Whatever the tests do, it must not open on the desktop of whoever runs them.
        #[cfg(test)]
        let opener = tests::no_program;
        Self::with(cfg!(any(target_os = "macos", windows)), is_set, opener)
    }

    /// `has_screen` tells a system whose programs always find its own screen from one
    /// where they need to be told which.
    fn with(
        has_screen: bool,
        is_set: impl Fn(&str) -> bool,
        opener: fn(&Sight) -> Command,
    ) -> Self {
        let is_remote = is_set("SSH_CONNECTION") || is_set("SSH_TTY");
        let obstacle = if has_screen && is_remote {
            Some("Over SSH, this would open on the other computer")
        } else if !has_screen && !is_set("DISPLAY") && !is_set("WAYLAND_DISPLAY") {
            Some("There is no desktop here to open this on")
        } else {
            None
        };
        let no_clipboard = if is_remote {
            None
        } else if !cfg!(feature = "clipboard") {
            Some("This build has no clipboard")
        } else if !has_screen && !is_set("DISPLAY") {
            Some("There is no clipboard here (DISPLAY is not set)")
        } else {
            None
        };
        Self {
            obstacle,
            no_clipboard,
            terminal: is_remote.then(|| Box::new(io::stdout()) as _),
            opener,
            failures: channel(),
            clipboard: None,
            copying: None,
            started: None,
        }
    }

    /// Shows `sight`. Returns what to tell for now.
    pub fn open(&mut self, sight: Sight) -> String {
        if let Some(obstacle) = self.obstacle {
            return format!("{obstacle}: {sight}");
        }
        let notice = format!("Opening {sight}");
        let command = (self.opener)(&sight);
        let failures = self.failures.0.clone();
        let work = move || {
            if let Err(reason) = show(command, &sight) {
                // Nobody is there to read it if the view has been closed.
                let _ = failures.send(format!("{reason}: {sight}"));
            }
        };
        match thread::Builder::new().name("opener".into()).spawn(work) {
            Ok(_) => {
                self.started = Some(Instant::now());
                notice
            }
            Err(error) => format!("Nothing opened: {error}"),
        }
    }

    /// Copies `text`, which the user knows as `name`. Returns what to tell for now.
    pub fn copy(&mut self, name: &str, text: String) -> String {
        if let Some(reason) = self.no_clipboard {
            return by_hand(reason, &text);
        }
        if let Some(terminal) = &mut self.terminal {
            let notice = match osc52::send(terminal, &text) {
                Ok(()) => format!("Sent {name} to your terminal, which may ignore it"),
                Err(error) => format!("The terminal took nothing ({error})"),
            };
            return by_hand(&notice, &text);
        }
        let start = || Clipboard::start(clipboard::system);
        let clipboard = self.clipboard.get_or_insert_with(start);
        let since = Instant::now();
        self.started = Some(since);
        self.copying = Some(Copying {
            outcome: clipboard.copy(text.clone()),
            text,
            since,
            success: format!("{name} → clipboard"),
        });
        format!("Copying {name}")
    }

    /// What became of something, as soon as that is known and worth a notice.
    pub fn news(&mut self) -> Option<String> {
        let copied = self.copied();
        copied.or_else(|| self.failures.1.try_recv().ok())
    }

    /// Whether the last text is in the clipboard, or why it is not.
    fn copied(&mut self) -> Option<String> {
        let copying = self.copying.take()?;
        let reason = match copying.outcome.try_recv() {
            Ok(Ok(())) => return Some(copying.success),
            Ok(Err(error)) => format!("The clipboard does not work ({error})"),
            Err(TryRecvError::Disconnected) => "The clipboard broke down".into(),
            Err(TryRecvError::Empty) if copying.since.elapsed() > Duration::from_secs(2) => {
                "The clipboard has not answered yet".into()
            }
            Err(TryRecvError::Empty) => {
                self.copying = Some(copying);
                return None;
            }
        };
        Some(by_hand(&reason, &copying.text))
    }

    /// How long it takes until there may be news.
    pub fn wait(&self) -> Duration {
        match self.started.map(|at| at.elapsed()) {
            // Most things are quick.
            Some(since) if since < PATIENCE => {
                since.clamp(Duration::from_millis(10), Duration::from_millis(100))
            }
            _ => Duration::MAX,
        }
    }
}

fn by_hand(reason: &str, text: &str) -> String {
    format!("{reason}. To copy by hand: {text}")
}

/// The program of this system that shows `sight`. No shell reads what it gets.
#[cfg(target_os = "macos")]
fn opener(sight: &Sight) -> Command {
    let mut command = Command::new("open");
    match sight {
        Sight::Page(url) => command.arg(url),
        // `open` would start a folder like `shop.app` as a program. This shows where it is.
        Sight::Folder(folder) if folder.extension().is_some() => command.arg("-R").arg(folder),
        Sight::Folder(folder) => command.arg(folder),
    };
    command
}

/// The program of this system that shows `sight`. No shell reads what it gets.
#[cfg(windows)]
fn opener(sight: &Sight) -> Command {
    use std::os::windows::process::CommandExt;

    let mut command = Command::new("explorer");
    match sight {
        Sight::Page(url) => command.arg(url),
        // Explorer divides what it gets at every comma outside of quotes. No name on
        // Windows contains a quote.
        Sight::Folder(folder) => command.raw_arg(format!("\"{}\"", plain_path(folder))),
    };
    command
}

/// The program of this system that shows `sight`. No shell reads what it gets.
#[cfg(not(any(target_os = "macos", windows)))]
fn opener(sight: &Sight) -> Command {
    let mut command = Command::new("xdg-open");
    match sight {
        Sight::Page(url) => command.arg(url),
        Sight::Folder(folder) => command.arg(folder),
    };
    command
}

/// Runs `command` to its end. An error says why it shows nothing.
fn show(mut command: Command, sight: &Sight) -> Result<(), String> {
    // Some of these programs show another folder instead of a missing one.
    if matches!(sight, Sight::Folder(folder) if !folder.is_dir()) {
        return Err("This folder is gone".into());
    }
    // What the terminal sends to the view, like the end of its window, is not for them.
    #[cfg(unix)]
    std::os::unix::process::CommandExt::process_group(&mut command, 0);
    // What they print would end up in the picture.
    command
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    let program = command.get_program().to_string_lossy().into_owned();
    let started = Instant::now();
    match command.status() {
        // Explorer reports a failure whatever it does.
        Ok(status) if status.success() || cfg!(windows) || started.elapsed() > PATIENCE => Ok(()),
        Ok(_) => Err(format!("{program} could not open this")),
        Err(error) if error.kind() == ErrorKind::NotFound => {
            Err(format!("This needs {program}, which is not installed"))
        }
        Err(error) => Err(format!("{program} did not start, {error}")),
    }
}

#[cfg(test)]
pub mod tests;
