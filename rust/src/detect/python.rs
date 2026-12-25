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
mod tests {
    use crate::detect::fixture::{probe, Fixture};

    #[test]
    fn servers_show_the_framework_of_the_module_they_load() {
        let root = Fixture::new();
        root.file(
            "api/main.py",
            "from fastapi import FastAPI\napp = FastAPI()",
        );
        root.file("web.py", "import flask\napp = flask.Flask('web')");
        root.file(
            "site/wsgi.py",
            "from django.core.wsgi import get_wsgi_application",
        );
        root.file("plain.py", "async def app(scope, receive, send): ...");
        for (command, label) in [
            ("python venv/bin/uvicorn api.main:app", Some("FastAPI")),
            (
                "python -m uvicorn --port 8000 main:app --app-dir api",
                Some("FastAPI"),
            ),
            ("python -X dev -m uvicorn plain:app", Some("Uvicorn")),
            ("python venv/bin/uvicorn installed:app", Some("Uvicorn")),
            (
                r"python.exe C:\venv\Scripts\uvicorn.exe plain:app",
                Some("Uvicorn"),
            ),
            ("python uvicorn_config.py", None),
            (
                "python venv/bin/gunicorn -k uvicorn.workers.UvicornWorker api.main:app",
                Some("FastAPI"),
            ),
            ("python venv/bin/gunicorn -w 4 web:app", Some("Flask")),
            ("python venv/bin/gunicorn site.wsgi", Some("Django")),
            ("python venv/bin/gunicorn plain:app", Some("Gunicorn")),
            ("python -m gunicorn_exporter plain:app", None),
            ("python venv/bin/fastapi dev api/main.py", Some("FastAPI")),
            ("python -m fastapi run", Some("FastAPI")),
            ("python venv/bin/fastapi login", None),
            ("python -m api.main", Some("FastAPI")),
            ("python -c uvicorn", None),
        ] {
            assert_eq!(root.label(command), label, "{command}");
        }
        for (title, label) in [
            ("gunicorn: master [web:app]", Some("Flask")),
            ("gunicorn: worker [plain:app]", Some("Gunicorn")),
            ("gunicorn-like: master [web:app]", None),
        ] {
            let service = probe("python3", &[title], Some(&root.0));
            assert_eq!(service.framework, label, "{title}");
        }
        let api = probe(
            "python",
            &["python", "-m", "uvicorn", "api.main:app"],
            Some(&root.0),
        );
        assert_eq!(api.project_root.as_deref(), Some(root.0.as_path()));
    }

    /// VS Code starts a program under its debugger's name.
    #[test]
    fn a_debugger_shows_the_server_behind_it() {
        let root = Fixture::new();
        root.file("api/main.py", "from fastapi import FastAPI");
        root.file("web.py", "import flask");
        root.file("manage.py", "");
        let debugger = "python -X frozen_modules=off /ext/debugpy --connect 127.0.0.1:5678 \
                        --configure-qt none --adapter-access-token 3f9a";
        for (program, label) in [
            ("-m uvicorn api.main:app --reload", Some("FastAPI")),
            ("manage.py runserver", Some("Django")),
            ("web.py", Some("Flask")),
            ("-m pytest api/main.py", None),
            ("-c uvicorn", None),
        ] {
            let command = format!("{debugger} {program}");
            assert_eq!(root.label(&command), label, "{command}");
        }
        for (command, label) in [
            (
                "python -m debugpy --listen 5678 --wait-for-client web.py",
                Some("Flask"),
            ),
            // A reloading server starts itself again, and the debugger follows.
            (
                "python /ext/pydevd.py --port 5678 --multiprocess --file manage.py runserver",
                Some("Django"),
            ),
            (
                "python /ext/pydevd.py --module --port 5678 --file uvicorn api.main:app",
                Some("FastAPI"),
            ),
            (
                "python /ext/pydevd.py --port 5678 --file /ext/debugpy --listen 5679 web.py",
                Some("Flask"),
            ),
            ("python /ext/pydevd.py --port 5678 --server web.py", None),
            ("python /ext/debugpy/adapter --port 5678 web.py", None),
            ("python /ext/debugpy/launcher 5678 -- web.py", None),
        ] {
            assert_eq!(root.label(command), label, "{command}");
        }
    }

    #[test]
    fn scripts_and_notebooks_need_their_own_launcher() {
        let root = Fixture::new();
        root.file("serve.py", "import uvicorn\nuvicorn.run('api.main:app')");
        root.file(
            "list.py",
            "import sys, uvicorn as server\nserver.run('a:app')",
        );
        root.file(
            "extra.py",
            "import uvicorn_extra, sys  # not flask, uvicorn or both\nfrom web import flask",
        );
        root.file("dash.py", "import streamlit as st");
        for (command, label) in [
            ("python serve.py", Some("Uvicorn")),
            ("python list.py", Some("Uvicorn")),
            ("python extra.py", None),
            ("python venv/bin/streamlit run dash.py", Some("Streamlit")),
            ("python -m streamlit hello", Some("Streamlit")),
            ("python dash.py", None),
            ("python venv/bin/streamlit config show", None),
            ("python venv/bin/jupyter-lab --no-browser", Some("Jupyter")),
            ("python -m notebook", Some("Jupyter")),
            ("python venv/bin/jupyter lab", Some("Jupyter")),
            ("python venv/bin/jupyter nbconvert lab", None),
            ("python -m ipykernel_launcher -f kernel.json", None),
            ("notebook", None),
        ] {
            assert_eq!(root.label(command), label, "{command}");
        }
    }
}
