//! What opens where, and what is told when it does not.

use super::*;

/// A desktop on which `opener` stands in for the program of the system.
pub fn with_opener(opener: fn(&Sight) -> Command) -> Desktop {
    Desktop::with(true, |_| false, opener)
}

fn page() -> Sight {
    Sight::Page("http://localhost:3000".into())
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

/// Waits for the reason why nothing opened.
fn failure(desktop: &Desktop) -> String {
    let started = Instant::now();
    loop {
        if let Some(failure) = desktop.failure() {
            return failure;
        }
        assert!(started.elapsed() < Duration::from_secs(20), "no failure");
        thread::sleep(Duration::from_millis(10));
    }
}

#[test]
fn a_missing_program_or_folder_is_told() {
    let mut desktop = with_opener(|_| Command::new("portharbour-has-no-such-program"));
    assert_eq!(desktop.wait(), Duration::MAX);
    assert_eq!(desktop.open(page()), "Opening http://localhost:3000");
    assert!(desktop.wait() < Duration::from_secs(1));
    assert_eq!(
        failure(&desktop),
        "This needs portharbour-has-no-such-program, which is not installed: http://localhost:3000"
    );
    desktop.open(Sight::Folder("/no/such/folder".into()));
    assert_eq!(failure(&desktop), "This folder is gone: /no/such/folder");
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
        failure(&desktop),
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
