//! Frameworks that a launched source file imports.

use std::path::Path;

use super::node::launchers::without_version;
use super::project::read_start;
use super::Runtime;

// The first match counts. A framework that builds on another one, or that
// brings its own server, stands before it.
const JAVASCRIPT: &[(&str, &str)] = &[
    ("@nestjs/core", "NestJS"),
    ("fastify", "Fastify"),
    ("@remix-run/express", "Remix"),
    ("@react-router/express", "React Router"),
    ("express", "Express"),
];
const PYTHON: &[(&str, &str)] = &[
    ("fastapi", "FastAPI"),
    ("django.core.asgi", "Django"),
    ("django.core.wsgi", "Django"),
    ("flask", "Flask"),
    ("uvicorn", "Uvicorn"),
];

// Inspect just the launched source file. Sibling programs often share a
// manifest while serving different protocols.
pub fn framework(runtime: Runtime, file: &Path) -> Option<&'static str> {
    // A module of the package counts too, after the language's own separator.
    let (frameworks, separator, imported): (_, _, fn(&str) -> Vec<&str>) = match runtime {
        Runtime::Node | Runtime::Deno | Runtime::Bun => (JAVASCRIPT, '/', |line| {
            javascript_import(line).into_iter().collect()
        }),
        Runtime::Python => (PYTHON, '.', python_imports),
        _ => return None,
    };
    let prefix = read_start(file, 16 * 1024)?;
    let source = String::from_utf8_lossy(&prefix);
    let imports: Vec<&str> = source
        .lines()
        .flat_map(|line| imported(line.trim()))
        .collect();
    let is_imported = |package: &str| {
        imports.iter().any(|import| {
            import
                .strip_prefix(package)
                .is_some_and(|rest| rest.is_empty() || rest.starts_with(separator))
        })
    };
    frameworks
        .iter()
        .find(|(package, _)| is_imported(package))
        .map(|&(_, label)| label)
}

/// The modules in `import a.b, c as d` and `from a.b import c`.
fn python_imports(line: &str) -> Vec<&str> {
    let code = line.split('#').next().unwrap_or_default();
    let Some((keyword, rest)) = code.split_once(char::is_whitespace) else {
        return Vec::new();
    };
    let parts = rest.split(',');
    let mut modules = parts.filter_map(|part| part.split_whitespace().next());
    match keyword {
        "import" => modules.collect(),
        "from" if rest.split_whitespace().nth(1) == Some("import") => {
            modules.next().into_iter().collect()
        }
        _ => Vec::new(),
    }
}

/// The package that a line of JavaScript or TypeScript imports.
fn javascript_import(line: &str) -> Option<&str> {
    // The closing line of an import can stand alone.
    let module = if line.starts_with("import ") || line.starts_with('}') {
        let (_, from) = line.split_once(" from ")?;
        quoted(from.trim_start())?.0
    } else {
        required(line)?
    };
    Some(match module.strip_prefix("npm:") {
        Some(package) => without_version(package),
        None => module,
    })
}

/// The package in a direct `require(...)` or an initialized binding. Quoted
/// descriptions of `require(...)` are not executable imports.
fn required(line: &str) -> Option<&str> {
    let bound = ["const ", "let ", "var ", "module.exports "]
        .iter()
        .any(|start| line.starts_with(start));
    let call = if bound {
        let value = line.split_once('=')?.1.trim_start();
        // Compilers wrap the call, as in `__importDefault(require("express"))`.
        match value.split_once("(require") {
            Some((wrapper, call)) if !wrapper.contains(['\'', '"', '`']) => call,
            _ => value.strip_prefix("require")?,
        }
    } else {
        line.strip_prefix("require")?
    };
    let (package, rest) = quoted(call.trim_start().strip_prefix('(')?.trim_start())?;
    rest.trim_start().starts_with(')').then_some(package)
}

/// The text between quotes and what follows it.
fn quoted(text: &str) -> Option<(&str, &str)> {
    let quote = text.chars().next().filter(|c| matches!(c, '\'' | '"'))?;
    text[1..].split_once(quote)
}

#[cfg(test)]
mod tests {
    use crate::detect::fixture::{probe, Fixture};

    #[test]
    fn sibling_entry_points_need_their_own_framework_evidence() {
        let root = Fixture::new();
        root.file(
            "package.json",
            r#"{"name":"backend","dependencies":{"express":"5"}}"#,
        );
        for (script, contents, expected) in [
            (
                "socket.js",
                "const net = require('node:net'); net.createServer().listen(0);",
                None,
            ),
            (
                "common.cjs",
                "const express = require ( 'express' ); express().listen(0);",
                Some("Express"),
            ),
            (
                "module.mjs",
                "import service from \"express\"; service().listen(0);",
                Some("Express"),
            ),
            (
                "wrapped.js",
                "const app = require('./app'); app.listen(0);",
                None,
            ),
            (
                "comment.js",
                "// const express = require('express');\nconst net = require('net');",
                None,
            ),
            ("other.js", "const docs = \"require('express')\";", None),
        ] {
            root.file(script, contents);
            let service = probe("node", &["node", script], Some(&root.0));
            assert_eq!(service.framework, expected, "{script}");
            assert_eq!(service.project.as_deref(), Some("backend"));
        }
        root.file(
            "apps/site/app.py",
            "from flask import Flask\napp = Flask(__name__)",
        );
        root.file("apps/site/pyproject.toml", "");
        root.file("tools/requirements.txt", "");
        for args in [
            vec!["python", "../apps/site/app.py"],
            vec![
                "python",
                "-m",
                "flask",
                "--app",
                "../apps/site/app.py:app",
                "run",
            ],
            vec!["python", "-m", "flask", "--app=../apps/site/app.py", "run"],
        ] {
            let service = probe("python", &args, Some(&root.0.join("tools")));
            assert_eq!(service.framework, Some("Flask"));
            assert_eq!(service.project.as_deref(), Some("site"));
        }
    }

    #[test]
    fn compiled_and_typed_entries_show_their_framework() {
        let root = Fixture::new();
        for (script, contents, label) in [
            (
                "dist/main.js",
                "\"use strict\";\nconst core_1 = require(\"@nestjs/core\");",
                Some("NestJS"),
            ),
            (
                "dist/apps/api/main.js",
                "/***/ ((module) => {\nmodule.exports = require(\"@nestjs/core\");",
                Some("NestJS"),
            ),
            (
                "src/main.ts",
                "import express from 'express';\nimport {\n  NestFactory,\n} from '@nestjs/core';",
                Some("NestJS"),
            ),
            (
                "worker.js",
                "const { Injectable } = require('@nestjs/common');",
                None,
            ),
            (
                "fast.js",
                "const app = require('fastify')({ logger: true });",
                Some("Fastify"),
            ),
            (
                "fast.cjs",
                "const fastify_1 = __importDefault(require(\"fastify\"));",
                Some("Fastify"),
            ),
            ("plugin.js", "const fp = require('fastify-plugin');", None),
            (
                "bundled.js",
                "var import_fastify = __toESM(require(\"fastify\"));",
                Some("Fastify"),
            ),
            (
                "helped.js",
                "const express_1 = (0, tslib_1.__importDefault)(require(\"express\"));",
                Some("Express"),
            ),
            (
                "quoted.js",
                "const docs = \"wrap(require('express'))\";\n// wrap(require('express'))",
                None,
            ),
            ("legacy.js", "const app = require('express.io')();", None),
            (
                "remix.js",
                "import { createRequestHandler } from \"@remix-run/express\";\nimport express from \"express\";",
                Some("Remix"),
            ),
            (
                "router.js",
                "import express from 'express';\nimport { createRequestHandler } from '@react-router/express';",
                Some("React Router"),
            ),
            (
                "typed.js",
                "const express_1 = __importDefault(require(\"express\"));",
                Some("Express"),
            ),
        ] {
            root.file(script, contents);
            let command = format!("node --enable-source-maps {script}");
            assert_eq!(root.label(&command), label, "{script}");
        }
        // Nest starts its build without the extension.
        assert_eq!(root.label("node dist/main"), Some("NestJS"));
    }
}
