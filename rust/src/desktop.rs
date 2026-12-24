//! The desktop around the terminal: it opens pages and folders, and keeps what was
//! copied. Nothing here holds up the view.

mod clipboard;

use std::fmt;
use std::io::ErrorKind;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::mpsc::{channel, Receiver, Sender};
use std::thread;
use std::time::{Duration, Instant};

use crate::app::plain_path;
use clipboard::Clipboard;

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
    opener: fn(&Sight) -> Command,
    clipboard: Option<Clipboard>,
    /// Since when there may be news.
    started: Option<Instant>,
    news: (Sender<String>, Receiver<String>),
}

impl Desktop {
    pub fn new() -> Self {
        let is_set = |name: &str| std::env::var_os(name).is_some_and(|value| !value.is_empty());
        Self::with(cfg!(any(target_os = "macos", windows)), is_set, opener)
    }

    /// `has_screen` tells a system whose programs always find its own screen from one
    /// where they need to be told which.
    fn with(
        has_screen: bool,
        is_set: impl Fn(&str) -> bool,
        opener: fn(&Sight) -> Command,
    ) -> Self {
        let obstacle = if has_screen && (is_set("SSH_CONNECTION") || is_set("SSH_TTY")) {
            Some("Over SSH, this would open on the other computer")
        } else if !has_screen && !is_set("DISPLAY") && !is_set("WAYLAND_DISPLAY") {
            Some("There is no desktop here to open this on")
        } else {
            None
        };
        let no_clipboard = if !cfg!(feature = "clipboard") {
            Some("This build has no clipboard")
        } else if !has_screen && !is_set("DISPLAY") {
            Some("There is no clipboard here (DISPLAY is not set)")
        } else {
            None
        };
        Self {
            obstacle,
            no_clipboard,
            opener,
            clipboard: None,
            started: None,
            news: channel(),
        }
    }

    /// Shows `sight`. Returns what to tell for now.
    pub fn open(&mut self, sight: Sight) -> String {
        if let Some(obstacle) = self.obstacle {
            return format!("{obstacle}: {sight}");
        }
        let command = (self.opener)(&sight);
        self.start(format!("Opening {sight}"), move || {
            let reason = show(command, &sight).err()?;
            Some(format!("{reason}: {sight}"))
        })
    }

    /// Copies `text`, which the user knows as `name`. Returns what to tell for now.
    pub fn copy(&mut self, name: &str, text: String) -> String {
        let order = text.clone();
        let refusal = move |reason: &str| format!("{reason}. To copy by hand: {text}");
        if let Some(reason) = self.no_clipboard {
            return refusal(reason);
        }
        let start = || Clipboard::start(clipboard::system);
        let outcome = self.clipboard.get_or_insert_with(start).copy(order);
        // Where there is no desktop at all, nothing gets here.
        let place = match self.obstacle {
            Some(_) => "clipboard of the other computer",
            None => "clipboard",
        };
        let success = format!("{name} → {place}");
        self.start(format!("Copying {name}"), move || {
            Some(match outcome.recv_timeout(Duration::from_secs(2)) {
                Ok(Ok(())) => success,
                Ok(Err(error)) => refusal(&format!("The clipboard does not work ({error})")),
                Err(_) => refusal("The clipboard has not answered yet"),
            })
        })
    }

    /// Does `work` beside the view. What that returns is news. Returns `notice`, or why
    /// nothing happens.
    fn start(
        &mut self,
        notice: String,
        work: impl FnOnce() -> Option<String> + Send + 'static,
    ) -> String {
        let news = self.news.0.clone();
        let work = move || {
            if let Some(notice) = work() {
                // Nobody is there to read it if the view has been closed.
                let _ = news.send(notice);
            }
        };
        match thread::Builder::new().name("desktop".into()).spawn(work) {
            Ok(_) => {
                self.started = Some(Instant::now());
                notice
            }
            Err(error) => format!("This does not work now: {error}"),
        }
    }

    /// What became of something, as soon as that is known and worth a notice.
    pub fn news(&self) -> Option<String> {
        self.news.1.try_recv().ok()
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
