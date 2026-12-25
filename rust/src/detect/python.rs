//! Python launchers.

use std::path::PathBuf;

use super::{split_options, Launch, Runtime};
use crate::program::{plain, Program};

// Options of the debugger that VS Code uses, with the next word as their value.
const DEBUGGER_VALUED: &[&str] = &[
    "--connect",
    "--listen",
    "--log-to",
    "--configure-qt",
    "--configure-subProcess",
    "--parent-session-pid",
    "--adapter-access-token",
];

pub fn launch(program: &Program) -> Option<(Runtime, Launch)> {
    let launch = if let Some(title) = program.title().strip_prefix("gunicorn: ") {
        // With setproctitle installed, `gunicorn: master [package.module:app]`
        // replaces the arguments.
        let app = title.split(['[', ']']).nth(1).unwrap_or_default();
        Some(server("Gunicorn", program, &[app]))
    } else if program.runs("python") {
        interpreter(program, program.args())
    } else {
        // Windows starts these commands through a program of the same name.
        program
            .names
            .iter()
            .find_map(|name| command(program, name, program.args()))
    };
    Some((Runtime::Python, launch?))
}

fn interpreter(program: &Program, args: &[&str]) -> Option<Launch> {
    let valued = ["-X", "-W", "--check-hash-based-pycs"];
    match split_options(args, &valued, &["-m", "-c", "-"]).1 {
        ["-m", module, args @ ..] => {
            let name = match *module {
                "django" => "django-admin",
                "jupyterlab" => "jupyter-lab",
                "notebook" => "jupyter-notebook",
                "jupyter_server" => "jupyter-server",
                name => name,
            };
            command(program, name, args).or_else(|| {
                let file = module_file(program, None, module)?;
                Some(Launch::Entry(None, file))
            })
        }
        [script, args @ ..] if !script.starts_with('-') => {
            let name = plain(script);
            let name = name.strip_suffix("-script.py").unwrap_or(&name);
            if name == "manage.py" && args.first() == Some(&"runserver") {
                return Some(Launch::Entry(Some("Django"), script.into()));
            }
            command(program, name, args).or_else(|| {
                name.ends_with(".py")
                    .then(|| Launch::Entry(None, script.into()))
            })
        }
        _ => None,
    }
}

/// What an installed command serves.
fn command(program: &Program, name: &str, args: &[&str]) -> Option<Launch> {
    Some(match (name, args) {
        // Python's own arguments follow the debugger's options.
        ("debugpy", _) => {
            let (_, debugged) = split_options(args, DEBUGGER_VALUED, &["-m", "-c"]);
            interpreter(program, debugged)?
        }
        // The debugger's own start of a program that restarted itself.
        ("pydevd.py", _) => {
            let at = args.iter().position(|arg| *arg == "--file")?;
            let module = args[..at].contains(&"--module").then_some("-m");
            let debugged = module.into_iter().chain(args[at + 1..].iter().copied());
            interpreter(program, &debugged.collect::<Vec<_>>())?
        }
        ("flask", _) => flask(args)?,
        ("django-admin", ["runserver", ..]) => Launch::Framework("Django"),
        ("uvicorn", _) => server("Uvicorn", program, args),
        ("gunicorn", _) => server("Gunicorn", program, args),
        ("fastapi", ["dev" | "run", args @ ..]) => script("FastAPI", args),
        ("streamlit", ["run" | "hello", args @ ..]) => script("Streamlit", args),
        ("jupyter-lab" | "jupyter-notebook" | "jupyter-server", _)
        | ("jupyter", ["lab" | "notebook" | "server", ..]) => Launch::Framework("Jupyter"),
        _ => return None,
    })
}

fn script(label: &'static str, args: &[&str]) -> Launch {
    match args.iter().find(|arg| arg.ends_with(".py")) {
        Some(path) => Launch::Entry(Some(label), path.into()),
        None => Launch::Framework(label),
    }
}

/// A server that loads `package.module:app` from the project.
fn server(label: &'static str, program: &Program, args: &[&str]) -> Launch {
    let folder = args.iter().enumerate().find_map(|(at, arg)| {
        let (option, value) = match arg.split_once('=') {
            Some((option, value)) => (option, value),
            None => (*arg, args.get(at + 1).copied()?),
        };
        matches!(option, "--app-dir" | "--chdir").then_some(value)
    });
    // An option's value can look like a module, so only one with a file counts,
    // and one that names its application goes first.
    let (named, bare): (Vec<&str>, Vec<&str>) = args.iter().partition(|arg| arg.contains(':'));
    let file = named.into_iter().chain(bare).find_map(|arg| {
        let module = arg.split(':').next()?;
        module_file(program, folder, module)
    });
    match file {
        Some(file) => Launch::Application(label, file),
        None => Launch::Framework(label),
    }
}

/// The project's file for a dotted module name.
fn module_file(program: &Program, folder: Option<&str>, module: &str) -> Option<PathBuf> {
    let is_name = |part: &str| {
        part.starts_with(|c: char| c.is_alphabetic() || c == '_')
            && part.chars().all(|c| c.is_alphanumeric() || c == '_')
    };
    if !module.split('.').all(is_name) {
        return None;
    }
    let path = program
        .resolve(folder.unwrap_or("."))?
        .join(module.replace('.', "/"));
    [path.with_extension("py"), path.join("__init__.py")]
        .into_iter()
        .find(|file| file.is_file())
}

fn flask(args: &[&str]) -> Option<Launch> {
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
            return Some(Launch::Entry(Some("Flask"), path.into()));
        }
    }
    Some(Launch::Framework("Flask"))
}

#[cfg(test)]
mod tests;
