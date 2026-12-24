//! Frameworks imported by the launched source file.

use std::fs;
use std::io::Read;
use std::path::Path;

use super::Runtime;

// Inspect just the launched source file. Sibling programs often share a
// manifest while serving different protocols.
pub fn framework(runtime: Runtime, file: &Path) -> Option<&'static str> {
    if runtime == Runtime::Java {
        return None;
    }
    let mut prefix = Vec::new();
    fs::File::open(file)
        .ok()?
        .take(16 * 1024)
        .read_to_end(&mut prefix)
        .ok()?;
    for line in String::from_utf8_lossy(&prefix).lines().map(str::trim) {
        match runtime {
            Runtime::Node if imports_express(line) => return Some("Express"),
            Runtime::Python => {
                let mut words = line.split_whitespace();
                match (words.next(), words.next(), words.next()) {
                    (Some("from"), Some("flask"), Some("import"))
                    | (Some("import"), Some("flask"), _) => return Some("Flask"),
                    _ => {}
                }
            }
            _ => {}
        }
    }
    None
}

fn imports_express(line: &str) -> bool {
    if line.starts_with("import ") {
        if let Some((_, from)) = line.split_once(" from ") {
            return quoted_express(from.trim_start()).is_some();
        }
    }
    // Recognize a direct require(...) or an initialized binding, without
    // treating quoted descriptions of require(...) as executable imports.
    let expr = if line.starts_with("const ") || line.starts_with("let ") || line.starts_with("var ")
    {
        let Some((_, rhs)) = line.split_once('=') else {
            return false;
        };
        rhs.trim_start()
    } else {
        line
    };
    expr.strip_prefix("require")
        .and_then(|s| s.trim_start().strip_prefix('('))
        .and_then(|s| quoted_express(s.trim_start()))
        .is_some_and(|s| s.trim_start().starts_with(')'))
}

fn quoted_express(text: &str) -> Option<&str> {
    text.strip_prefix("'express'")
        .or_else(|| text.strip_prefix("\"express\""))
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
}
