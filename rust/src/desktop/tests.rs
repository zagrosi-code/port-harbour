//! What opens where, and what is told when it does not.

use std::cell::RefCell;
use std::panic::resume_unwind;
use std::rc::Rc;

use super::*;

/// Stands in for the program of the system.
pub fn no_program(_: &Sight) -> Command {
    Command::new("portharbour-has-no-such-program")
}

/// A desktop on which `opener` stands in for the program of the system.
pub fn with_opener(opener: fn(&Sight) -> Command) -> Desktop {
    Desktop::with(true, |_| false, opener)
}

fn page() -> Sight {
    Sight::Page("http://localhost:3000".into())
}

/// Whoever runs the tests has a browser too.
#[test]
fn no_test_starts_the_program_of_the_system() {
    let command = (Desktop::new().opener)(&page());
    assert_eq!(command.get_program(), "portharbour-has-no-such-program");
}

/// The program and what it gets.
fn words(sight: Sight) -> Vec<String> {
    let command = opener(&sight);
    let words = std::iter::once(command.get_program()).chain(command.get_args());
    words
        .map(|word| word.to_string_lossy().into_owned())
        .collect()
}

#[test]
fn a_page_or_folder_is_one_argument_of_the_opener() {
    let program = match std::env::consts::OS {
        "macos" => "open",
        "windows" => "explorer",
        _ => "xdg-open",
    };
    assert_eq!(words(page()), [program, "http://localhost:3000"]);
    let folder = "/work/tea, $(shop) & \"co\"";
    let quoted = format!("\"{folder}\"");
    let expected = if cfg!(windows) { &quoted } else { folder };
    assert_eq!(words(Sight::Folder(folder.into())), [program, expected]);
}

#[test]
#[cfg(target_os = "macos")]
fn a_folder_that_looks_like_a_program_is_not_started() {
    let words = words(Sight::Folder("/work/shop.app".into()));
    assert_eq!(words, ["open", "-R", "/work/shop.app"]);
}

#[test]
fn nothing_opens_where_nobody_would_see_it() {
    for (has_screen, variable, reason) in [
        (true, "", None),
        (true, "DISPLAY", None),
        (true, "SSH_TTY", Some("Over SSH")),
        (true, "SSH_CONNECTION", Some("Over SSH")),
        (false, "", Some("no desktop")),
        (false, "SSH_TTY", Some("no desktop")),
        (false, "DISPLAY", None),
        (false, "WAYLAND_DISPLAY", None),
    ] {
        let starts_nothing = |_: &Sight| panic!("this must not be asked for");
        let mut desktop = Desktop::with(has_screen, |name| name == variable, starts_nothing);
        assert_eq!(desktop.obstacle.is_some(), reason.is_some(), "{variable}");
        if let Some(reason) = reason {
            let notice = desktop.open(page());
            assert!(notice.contains(reason), "{notice}");
            assert!(notice.ends_with(": http://localhost:3000"), "{notice}");
        }
    }
}

/// Waits for the end of what was started last.
fn news(desktop: &mut Desktop) -> String {
    let started = Instant::now();
    loop {
        if let Some(news) = desktop.news() {
            return news;
        }
        assert!(started.elapsed() < Duration::from_secs(20), "no news");
        thread::sleep(Duration::from_millis(10));
    }
}

#[test]
fn a_missing_program_or_folder_is_told() {
    let mut desktop = with_opener(no_program);
    assert_eq!(desktop.wait(), Duration::MAX);
    assert_eq!(desktop.open(page()), "Opening http://localhost:3000");
    assert!(desktop.wait() < Duration::from_secs(1));
    assert_eq!(
        news(&mut desktop),
        "This needs portharbour-has-no-such-program, which is not installed: http://localhost:3000"
    );
    desktop.open(Sight::Folder("/no/such/folder".into()));
    assert_eq!(news(&mut desktop), "This folder is gone: /no/such/folder");
}

#[cfg(unix)]
fn shell(script: &str) -> Command {
    let mut command = Command::new("sh");
    command.args(["-c", script]);
    command
}

#[test]
#[cfg(unix)]
fn an_opener_neither_holds_up_nor_draws_on_the_view() {
    let mut desktop = with_opener(|_| shell("sleep 1; exit 3"));
    let started = Instant::now();
    desktop.open(page());
    assert!(started.elapsed() < Duration::from_millis(500));
    assert_eq!(
        news(&mut desktop),
        "sh could not open this: http://localhost:3000"
    );

    // The script fails if it could read or write here.
    let silent = |fd: &str| format!("[ /dev/{fd} -ef /dev/null ]");
    let script = ["stdin", "stdout", "stderr"].map(silent).join(" && ");
    assert_eq!(show(shell(&script), &page()), Ok(()));
    // It has a group of its own, so no signal for the view reaches it.
    let group = "[ $(ps -o pgid= -p $$) = $$ ]";
    assert_eq!(show(shell(group), &page()), Ok(()));
}

/// A desktop on which `copier` stands in for the clipboard, whatever this build has.
fn with_clipboard<F>(copier: impl FnOnce() -> F + Send + 'static) -> Desktop
where
    F: FnMut(String) -> Result<(), String>,
{
    let mut desktop = with_opener(opener);
    desktop.no_clipboard = None;
    desktop.clipboard = Some(Clipboard::start(copier));
    desktop
}

#[test]
fn what_was_copied_is_told_and_what_was_not_too() {
    let mut desktop = with_clipboard(|| {
        |text| match text.as_str() {
            "7" => Ok(()),
            // This prints nothing, unlike `panic!`.
            "8" => resume_unwind(Box::new(())),
            _ => Err("it is full".into()),
        }
    });
    assert_eq!(desktop.copy("PID 7", "7".into()), "Copying PID 7");
    assert_eq!(news(&mut desktop), "PID 7 → clipboard");
    desktop.copy("tea:80", "tea:80".into());
    assert_eq!(
        news(&mut desktop),
        "The clipboard does not work (it is full). To copy by hand: tea:80"
    );
    desktop.copy("PID 8", "8".into());
    let notice = "The clipboard broke down. To copy by hand: PID 8";
    assert_eq!(news(&mut desktop), notice);
}

#[test]
fn only_the_last_of_several_texts_is_told() {
    let (answers, inbox) = channel();
    let mut desktop = with_clipboard(move || move |_| inbox.recv().unwrap());
    desktop.copy("tea:80", "tea:80".into());
    desktop.copy("PID 7", "7".into());
    assert_eq!(desktop.news(), None);
    for _ in 0..2 {
        answers.send(Ok(())).unwrap();
    }
    assert_eq!(news(&mut desktop), "PID 7 → clipboard");
    assert_eq!(desktop.news(), None);
}

#[test]
fn a_clipboard_that_never_answers_holds_up_nothing() {
    let endless = |_| loop {
        thread::park();
    };
    let mut desktop = with_clipboard(move || endless);
    let started = Instant::now();
    desktop.copy("tea:80", "tea:80".into());
    assert!(started.elapsed() < Duration::from_millis(500));
    assert_eq!(
        news(&mut desktop),
        "The clipboard has not answered yet. To copy by hand: tea:80"
    );
    let started = Instant::now();
    drop(desktop);
    assert!(started.elapsed() < Duration::from_secs(5));
}

/// Who copies and quits at once still has the text.
#[test]
fn the_clipboard_finishes_before_the_view_is_gone() {
    struct Copied(Sender<String>);
    impl Drop for Copied {
        fn drop(&mut self) {
            let _ = self.0.send("handed over".into());
        }
    }
    let (texts, copied) = channel();
    let mut desktop = with_clipboard(|| {
        let copied = Copied(texts);
        move |text| {
            thread::sleep(Duration::from_millis(100));
            // Nobody is there any more if this took too long.
            let _ = copied.0.send(text);
            Ok(())
        }
    });
    desktop.copy("tea:80", "tea:80".into());
    let started = Instant::now();
    drop(desktop);
    // On a computer that is very busy, that second may be too short.
    let is_given_up = started.elapsed() >= Duration::from_secs(1);
    let copied: Vec<_> = copied.try_iter().collect();
    assert!(
        is_given_up || copied == ["tea:80", "handed over"],
        "{copied:?}"
    );
}

#[test]
fn without_a_clipboard_the_text_is_told() {
    for (has_screen, variable, has_clipboard) in [
        (true, "", true),
        (false, "", false),
        (false, "WAYLAND_DISPLAY", false),
        (false, "DISPLAY", true),
    ] {
        let mut desktop = Desktop::with(has_screen, |name| name == variable, opener);
        let has_clipboard = has_clipboard && cfg!(feature = "clipboard");
        assert_eq!(desktop.no_clipboard.is_none(), has_clipboard, "{variable}");
        if !has_clipboard {
            let notice = desktop.copy("PID 7", "7".into());
            assert!(notice.contains("no clipboard"), "{notice}");
            assert!(notice.ends_with(". To copy by hand: PID 7"), "{notice}");
        }
    }
}

/// A terminal that keeps what it gets.
#[derive(Clone, Default)]
struct Paper(Rc<RefCell<Vec<u8>>>);

impl Write for Paper {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        self.0.borrow_mut().write(bytes)
    }
    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

/// Whatever this build and this system have, that clipboard is of the wrong computer.
#[test]
fn over_ssh_a_copy_is_sent_to_the_terminal_and_to_nobody_else() {
    for variables in [
        &["SSH_CONNECTION"][..],
        &["SSH_TTY"],
        &["SSH_TTY", "DISPLAY"],
    ] {
        for has_screen in [true, false] {
            let is_set = |name: &str| variables.contains(&name);
            let mut desktop = Desktop::with(has_screen, is_set, opener);
            assert_eq!(desktop.no_clipboard, None);
            let paper = Paper::default();
            let terminal = desktop.terminal.as_mut().expect("a way to the terminal");
            *terminal = Box::new(paper.clone());
            assert_eq!(
                desktop.copy("PID 4101", "4101".into()),
                "Sent PID 4101 to your terminal, which may ignore it. To copy by hand: PID 4101"
            );
            assert_eq!(*paper.0.borrow(), b"\x1b]52;c;NDEwMQ==\x07");
            assert!(desktop.clipboard.is_none() && desktop.news().is_none());
        }
    }
    let here = Desktop::with(true, |_| false, opener);
    assert!(here.terminal.is_none());
}

#[test]
fn a_terminal_that_takes_nothing_is_told() {
    struct Closed;
    impl Write for Closed {
        fn write(&mut self, _: &[u8]) -> io::Result<usize> {
            Err(io::Error::other("it is closed"))
        }
        fn flush(&mut self) -> io::Result<()> {
            Ok(())
        }
    }
    let mut desktop = Desktop::with(true, |name| name == "SSH_TTY", opener);
    desktop.terminal = Some(Box::new(Closed));
    assert_eq!(
        desktop.copy("PID 7", "7".into()),
        "The terminal took nothing (it is closed). To copy by hand: PID 7"
    );
}
