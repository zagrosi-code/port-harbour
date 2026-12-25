//! Programs on Node, Deno and Bun.

mod builds;
pub mod launchers;

use super::{split_options, Launch, Runtime};
use crate::program::Program;

// Options that take the next word as their value.
const NODE_VALUED: &[&str] = &[
    "--require",
    "-r",
    "--import",
    "--loader",
    "--experimental-loader",
    "--env-file",
    "--env-file-if-exists",
    "--conditions",
    "-C",
    "--watch-path",
    "--title",
];
const DENO_VALUED: &[&str] = &[
    "--config",
    "-c",
    "--import-map",
    "--preload",
    "--conditions",
    "--cert",
    "--location",
    "--seed",
    "--ext",
    "--log-level",
    "-L",
    "--port",
    "--host",
];
const BUN_VALUED: &[&str] = &[
    "--preload",
    "-r",
    "--require",
    "--import",
    "--env-file",
    "--cwd",
    "--port",
    "--conditions",
    "--define",
    "-d",
    "--tsconfig-override",
];
const TYPESCRIPT_VALUED: &[&str] = &[
    "--require",
    "-r",
    "--project",
    "-P",
    "--cwd",
    "--dir",
    "--compiler",
    "-C",
    "--compiler-options",
    "--compilerOptions",
    "-O",
    "--ignore",
    "-I",
    "--ignore-diagnostics",
    "--ignoreDiagnostics",
    "-D",
    "--scope-dir",
    "--scopeDir",
    "--transpiler",
];
// Code on the command line or from a pipe is no file to look into.
const CODE: &[&str] = &["-e", "--eval", "-p", "--print", "-"];

pub(super) fn launch(program: &Program) -> Option<(Runtime, Launch)> {
    let runtime = runtime(program);
    let names = program.names.iter().map(String::as_str);
    if let Some(label) = names
        .chain(runtime.map(|_| program.title()))
        .find_map(titled)
    {
        return Some((Runtime::Node, Launch::Framework(label)));
    }

    let runtime = runtime?;
    let (script, args) = script(program)?;
    let launch = launchers::launcher(script, args)
        .or_else(|| builds::nitro_build(program, script))
        .or_else(|| builds::project_build(program, script))
        .unwrap_or_else(|| match runtime {
            Runtime::Deno => Launch::Application("Deno", script.into()),
            Runtime::Bun => Launch::Application("Bun", script.into()),
            _ => Launch::Entry(None, script.into()),
        });
    Some((runtime, launch))
}

/// The framework in a process title.
fn titled(title: &str) -> Option<&'static str> {
    if title == "next-server" || title.starts_with("next-server (v") {
        Some("Next.js")
    } else if title == "ng serve" || title.starts_with("ng serve ") {
        Some("Angular")
    } else {
        None
    }
}

fn runtime(program: &Program) -> Option<Runtime> {
    // Bun answers to the name `node` for the tools it runs, so it goes first.
    [
        ("bun", Runtime::Bun),
        ("deno", Runtime::Deno),
        ("node", Runtime::Node),
        ("nodejs", Runtime::Node),
    ]
    .into_iter()
    .find_map(|(name, runtime)| program.runs(name).then_some(runtime))
}

/// The launched script and its arguments.
pub fn script<'w, 'a>(program: &'w Program<'a>) -> Option<(&'a str, &'w [&'a str])> {
    let (runtime, args) = (runtime(program)?, program.args());
    let (valued, commands): (_, &[&str]) = match runtime {
        Runtime::Deno => (DENO_VALUED, &["run", "serve"]),
        Runtime::Bun => (BUN_VALUED, &["run"]),
        _ => (NODE_VALUED, &[]),
    };
    let (_, mut command) = split_options(args, valued, CODE);
    let first = command.first()?;
    if commands.contains(first) {
        command = &command[1..];
    } else if runtime != Runtime::Node && !first.contains(['.', '/', '\\', ':']) {
        // `deno test` and `bun install` are commands, not files.
        return None;
    }
    let (script, args) = file(command, valued)?;
    if launchers::runs_typescript(script) {
        return file(args, TYPESCRIPT_VALUED);
    }
    Some((script, args))
}

/// The file after the options, and what follows it.
fn file<'w, 'a>(words: &'w [&'a str], valued: &[&str]) -> Option<(&'a str, &'w [&'a str])> {
    let (&file, args) = split_options(words, valued, CODE).1.split_first()?;
    (!file.starts_with('-')).then_some((file, args))
}

#[cfg(test)]
mod tests {
    use std::path::Path;

    use crate::detect::fixture::{probe, probe_program, Fixture};

    #[test]
    fn typescript_runners_show_the_framework_of_their_program() {
        let root = Fixture::new();
        root.file("src/main.ts", "import { NestFactory } from '@nestjs/core';");
        root.file("src/seed.ts", "import { readFile } from 'node:fs';");
        root.file("api/index.ts", "import express from 'express';");
        for (command, label) in [
            ("node node_modules/.bin/ts-node src/main.ts", Some("NestJS")),
            (
                "node /web/node_modules/.bin/../ts-node/dist/bin.js -P api.json src/main.ts",
                Some("NestJS"),
            ),
            (
                "node -r hook.js node_modules/ts-node-dev/lib/wrap.js src/main.ts",
                Some("NestJS"),
            ),
            // It completes the name of a file as Node does.
            ("node node_modules/.bin/ts-node src/main", Some("NestJS")),
            ("node node_modules/.bin/ts-node api", Some("Express")),
            ("node node_modules/.bin/ts-node src/seed", None),
            ("node node_modules/.bin/ts-node src/seed.ts", None),
            ("node node_modules/.bin/ts-node -e src/main.ts", None),
            ("node node_modules/.bin/ts-node-report src/main.ts", None),
        ] {
            assert_eq!(root.label(command), label, "{command}");
        }
    }

    #[test]
    fn node_is_found_behind_a_renamed_process() {
        let args = ["node", "node_modules/.bin/astro", "dev"];
        for (name, exe, label) in [
            // Node 24 calls its main thread this on Linux.
            ("MainThread", Some("/usr/local/bin/node"), Some("Astro")),
            ("MainThread", Some("/usr/bin/node-22"), Some("Astro")),
            // The system may hide another user's executable, but not its arguments.
            ("MainThread", None, Some("Astro")),
            ("MainThread", Some("/usr/bin/editor"), None),
        ] {
            let service = probe_program(name, exe.map(Path::new), &args, None);
            assert_eq!(service.framework, label, "{name} {exe:?}");
        }
        let serving = "ng serve --port 4300";
        assert_eq!(probe("node", &[serving], None).framework, Some("Angular"));
    }

    #[test]
    fn deno_and_bun_are_named_when_the_program_is_not() {
        let root = Fixture::new();
        root.file("main.ts", "Deno.serve(() => new Response());");
        root.file("api.ts", "import express from \"npm:express@^5\";");
        for (command, label) in [
            ("deno run --allow-net main.ts", Some("Deno")),
            ("deno serve --port 8000 main.ts", Some("Deno")),
            ("deno -A main.ts", Some("Deno")),
            ("deno run -A api.ts", Some("Express")),
            ("deno run -A npm:vite@7 --host", Some("Vite")),
            ("deno test main.ts", None),
            ("deno lsp", None),
            ("deno eval Deno.serve()", None),
            ("denort main.ts", None),
            ("bun main.ts", Some("Bun")),
            ("bun --hot run main.ts", Some("Bun")),
            ("bun run node_modules/.bin/nuxt dev", Some("Nuxt")),
            ("bun install", None),
            ("bun test main.ts", None),
            ("bun -e main.ts", None),
            ("bundle main.ts", None),
        ] {
            assert_eq!(root.label(command), label, "{command}");
        }
        // Bun answers to the name `node` for the tools it runs.
        let bun = Some(Path::new("/opt/bun/bin/bun"));
        let service = probe_program("node", bun, &["node", "main.ts"], Some(&root.0));
        assert_eq!(service.framework, Some("Bun"));
    }
}
