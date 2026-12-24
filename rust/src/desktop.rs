//! The desktop around the terminal: it opens pages and folders, and keeps what was
//! copied.

use std::fmt;
use std::io::ErrorKind;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::mpsc::{channel, Receiver, Sender};
use std::thread;
use std::time::{Duration, Instant};

use crate::app::plain_path;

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
    opener: fn(&Sight) -> Command,
    started: Option<Instant>,
    failures: (Sender<String>, Receiver<String>),
    #[cfg(feature = "clipboard")]
    clipboard: Option<arboard::Clipboard>,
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
        Self {
            obstacle,
            opener,
            started: None,
            failures: channel(),
            #[cfg(feature = "clipboard")]
            clipboard: None,
        }
    }

    /// Shows `sight`, without waiting for the program that does it. Returns what to tell.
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

    /// Why something did not open, as soon as that is known.
    pub fn failure(&self) -> Option<String> {
        self.failures.1.try_recv().ok()
    }

    /// How long it takes until `failure` may have an answer.
    pub fn wait(&self) -> Duration {
        match self.started {
            Some(at) if at.elapsed() < PATIENCE => Duration::from_millis(100),
            _ => Duration::MAX,
        }
    }

    /// Copies `text`. Returns the name of the clipboard, or why there is none.
    #[cfg(feature = "clipboard")]
    pub fn copy(&mut self, text: &str) -> Result<&'static str, String> {
        // On Linux, the text is gone with the program that copied it. So the clipboard
        // stays open as long as the view.
        let clipboard = self
            .clipboard
            .take()
            .map_or_else(arboard::Clipboard::new, Ok);
        let copied = clipboard.and_then(|mut clipboard| {
            clipboard.set_text(text)?;
            Ok(clipboard)
        });
        self.clipboard = Some(copied.map_err(|e| format!("The clipboard does not answer ({e})"))?);
        // Where there is no desktop at all, nothing gets here.
        Ok(match self.obstacle {
            Some(_) => "clipboard of the other computer",
            None => "clipboard",
        })
    }

    #[cfg(not(feature = "clipboard"))]
    pub fn copy(&mut self, _: &str) -> Result<&'static str, String> {
        Err("This build has no clipboard".into())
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
