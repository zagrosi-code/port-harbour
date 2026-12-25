//! Which Python servers their launchers tell.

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
