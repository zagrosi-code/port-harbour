//! Python launchers.

use super::{basename, Launch};

pub fn launch<'a>(args: &[&'a str]) -> Option<Launch<'a>> {
    let pos = args
        .iter()
        .position(|arg| !matches!(*arg, "-u" | "-O" | "-B" | "-E" | "-s" | "-S"))?;
    let (entry, rest) = args[pos..].split_first()?;
    let (entry, rest) = if *entry == "-m" {
        rest.split_first()?
    } else {
        (entry, rest)
    };
    match basename(entry) {
        "manage.py" if rest.first() == Some(&"runserver") => {
            Some(Launch::Entry(Some("Django"), entry))
        }
        "django" | "django-admin" if rest.first() == Some(&"runserver") => {
            Some(Launch::Framework("Django"))
        }
        "flask" => flask(rest),
        script if script.ends_with(".py") => Some(Launch::Entry(None, entry)),
        _ => None,
    }
}

pub fn flask<'a>(args: &[&'a str]) -> Option<Launch<'a>> {
    let run = args.iter().position(|&arg| arg == "run")?;
    let mut options = args[..run].iter().copied();
    while let Some(option) = options.next() {
        let app = if option == "--app" || option == "-A" {
            options.next()?
        } else if let Some(value) = option.strip_prefix("--app=") {
            value
        } else {
            continue;
        };
        // Flask accepts a file optionally followed by :app or :factory().
        // Preserve a Windows drive's colon when splitting off the object.
        let path = app
            .rsplit_once(':')
            .filter(|(_, attr)| !attr.contains(['/', '\\']))
            .map_or(app, |(path, _)| path);
        if path.ends_with(".py") {
            return Some(Launch::Entry(Some("Flask"), path));
        }
    }
    Some(Launch::Framework("Flask"))
}
