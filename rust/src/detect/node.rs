//! Node launchers and process titles.

use super::Launch;

pub fn is_next_title(name: &str) -> bool {
    name == "next-server" || name.starts_with("next-server (v")
}

pub fn launch<'a>(mut args: &[&'a str]) -> Option<Launch<'a>> {
    while let Some((&arg, rest)) = args.split_first() {
        if matches!(
            arg,
            "--require" | "-r" | "--import" | "--loader" | "--experimental-loader"
        ) {
            args = rest.get(1..)?;
        } else if matches!(arg, "-e" | "--eval" | "-p" | "--print" | "-") {
            return None;
        } else if arg.starts_with('-') {
            args = rest;
        } else {
            let normalized = arg.replace('\\', "/");
            let label = [
                ("next/dist/bin/next", "Next.js"),
                ("next/dist/server/lib/start-server.js", "Next.js"),
                ("node_modules/.bin/next", "Next.js"),
                ("vite/bin/vite.js", "Vite"),
                ("node_modules/.bin/vite", "Vite"),
                ("react-scripts/scripts/start.js", "React"),
                ("react-scripts/bin/react-scripts.js", "React"),
                ("node_modules/.bin/react-scripts", "React"),
                ("@angular/cli/bin/ng.js", "Angular"),
                ("node_modules/.bin/ng", "Angular"),
            ]
            .into_iter()
            .find(|(path, _)| {
                normalized == *path
                    || normalized
                        .strip_suffix(path)
                        .is_some_and(|prefix| prefix.ends_with('/'))
            });
            return Some(match label {
                Some((_, label @ ("Next.js" | "Vite"))) => {
                    // Both CLIs accept an explicit application directory as their
                    // first positional argument, optionally after the subcommand.
                    let args = match rest.split_first() {
                        Some((&("dev" | "serve" | "start" | "preview" | "build"), more)) => more,
                        _ => rest,
                    };
                    match args.first().filter(|path| !path.starts_with('-')) {
                        Some(path) => Launch::Directory(label, path),
                        None => Launch::Framework(label),
                    }
                }
                Some((_, label)) => Launch::Framework(label),
                None => Launch::Entry(None, arg),
            });
        }
    }
    None
}
