//! Programs on Node, Deno and Bun.

use super::project::read_json;
use super::{split_options, Launch, Runtime};
use crate::program::Program;

const WEBPACK: &str = "webpack-dev-server";
const SERVE: &[&str] = &["serve", "server", "s"];

/// Runners of the TypeScript program that they are given.
const TYPESCRIPT: &[&str] = &[
    "node_modules/.bin/ts-node",
    "node_modules/ts-node/dist/bin.js",
    "node_modules/ts-node-dev/lib/wrap.js",
];

/// Launchers by the end of their path. One that also builds or tests counts only
/// with the commands listed for it.
const LAUNCHERS: &[(&str, &str, &[&str])] = &[
    ("next/dist/bin/next", "Next.js", &[]),
    ("next/dist/server/lib/start-server.js", "Next.js", &[]),
    ("node_modules/.bin/next", "Next.js", &[]),
    ("vite/bin/vite.js", "Vite", &[]),
    ("node_modules/.bin/vite", "Vite", &[]),
    ("react-scripts/scripts/start.js", "React", &[]),
    ("react-scripts/bin/react-scripts.js", "React", &[]),
    ("node_modules/.bin/react-scripts", "React", &[]),
    ("@angular/cli/bin/ng.js", "Angular", &[]),
    ("node_modules/.bin/ng", "Angular", &[]),
    ("node_modules/nuxt/bin/nuxt.mjs", "Nuxt", &[]),
    ("node_modules/nuxi/bin/nuxi.mjs", "Nuxt", &[]),
    ("node_modules/nuxi/dist/dev/index.mjs", "Nuxt", &[]),
    ("node_modules/@nuxt/cli/bin/nuxi.mjs", "Nuxt", &[]),
    ("node_modules/@nuxt/cli/dist/dev/index.mjs", "Nuxt", &[]),
    ("node_modules/.bin/nuxt", "Nuxt", &[]),
    ("node_modules/.bin/nuxi", "Nuxt", &[]),
    ("node_modules/astro/bin/astro.mjs", "Astro", &[]),
    ("node_modules/astro/astro.js", "Astro", &[]),
    ("node_modules/.bin/astro", "Astro", &[]),
    ("node_modules/@remix-run/dev/dist/cli.js", "Remix", &[]),
    ("node_modules/@remix-run/serve/dist/cli.js", "Remix", &[]),
    ("node_modules/.bin/remix", "Remix", &[]),
    ("node_modules/.bin/remix-serve", "Remix", &[]),
    ("node_modules/fastify-cli/cli.js", "Fastify", &["start"]),
    ("node_modules/fastify-cli/lib/watch/fork.js", "Fastify", &[]),
    ("node_modules/.bin/fastify", "Fastify", &["start"]),
    ("node_modules/webpack/bin/webpack.js", WEBPACK, SERVE),
    ("node_modules/webpack-cli/bin/cli.js", WEBPACK, SERVE),
    ("node_modules/.bin/webpack", WEBPACK, SERVE),
    ("node_modules/.bin/webpack-cli", WEBPACK, SERVE),
    (
        "node_modules/webpack-dev-server/bin/webpack-dev-server.js",
        WEBPACK,
        &[],
    ),
    ("node_modules/.bin/webpack-dev-server", WEBPACK, &[]),
    (
        "node_modules/storybook/dist/bin/dispatcher.js",
        "Storybook",
        &["dev"],
    ),
    (
        "node_modules/storybook/bin/index.cjs",
        "Storybook",
        &["dev"],
    ),
    ("node_modules/storybook/index.js", "Storybook", &["dev"]),
    ("node_modules/sb/index.js", "Storybook", &["dev"]),
    ("node_modules/.bin/storybook", "Storybook", &["dev"]),
    ("node_modules/.bin/sb", "Storybook", &["dev"]),
    ("node_modules/.bin/start-storybook", "Storybook", &[]),
];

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

pub fn launch(program: &Program) -> Option<(Runtime, Launch)> {
    // Bun answers to the name `node` for the tools it runs, so it goes first.
    let runtime = [
        ("bun", Runtime::Bun),
        ("deno", Runtime::Deno),
        ("node", Runtime::Node),
        ("nodejs", Runtime::Node),
    ]
    .into_iter()
    .find_map(|(name, runtime)| program.runs(name).then_some(runtime));

    let names = program.names.iter().map(String::as_str);
    if let Some(label) = names
        .chain(runtime.map(|_| program.title()))
        .find_map(titled)
    {
        return Some((Runtime::Node, Launch::Framework(label)));
    }

    let runtime = runtime?;
    let (script, args) = script(runtime, program.args())?;
    let launch = launcher(script, args)
        .or_else(|| nitro_build(program, script))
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

/// The launched script and its arguments.
fn script<'w, 'a>(runtime: Runtime, args: &'w [&'a str]) -> Option<(&'a str, &'w [&'a str])> {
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
    let path = straight(script);
    if TYPESCRIPT.iter().any(|runner| leads_to(&path, runner)) {
        return file(args, TYPESCRIPT_VALUED);
    }
    Some((script, args))
}

/// The file after the options, and what follows it.
fn file<'w, 'a>(words: &'w [&'a str], valued: &[&str]) -> Option<(&'a str, &'w [&'a str])> {
    let (&file, args) = split_options(words, valued, CODE).1.split_first()?;
    (!file.starts_with('-')).then_some((file, args))
}

/// `path` with `/` between its parts and without steps into a folder and out again.
/// pnpm, and npm on Windows, start `node_modules/.bin/../astro/astro.js`.
fn straight(path: &str) -> String {
    let mut parts: Vec<&str> = Vec::new();
    for part in path.split(['/', '\\']) {
        match part {
            "" | "." => {}
            ".." if parts.last().is_some_and(|folder| *folder != "..") => {
                parts.pop();
            }
            part => parts.push(part),
        }
    }
    parts.join("/")
}

/// Whether `path` leads to the file `end` of any project.
fn leads_to(path: &str, end: &str) -> bool {
    path.strip_suffix(end)
        .is_some_and(|start| start.is_empty() || start.ends_with('/'))
}

fn launcher(script: &str, args: &[&str]) -> Option<Launch> {
    let path = match script.strip_prefix("npm:") {
        // Deno runs the command of a package that is not installed.
        Some(package) => format!("node_modules/.bin/{}", without_version(package)),
        None => straight(script),
    };
    let command = args.iter().find(|arg| !arg.starts_with('-'));
    let &(_, label, _) = LAUNCHERS.iter().find(|(end, _, commands)| {
        leads_to(&path, end)
            && (commands.is_empty() || command.is_some_and(|command| commands.contains(command)))
    })?;
    if matches!(label, "Next.js" | "Vite" | "Nuxt") {
        // These accept the application's directory as their first positional
        // argument, optionally after the subcommand.
        let args = match args {
            ["dev" | "serve" | "start" | "preview" | "build", args @ ..] => args,
            args => args,
        };
        if let Some(path) = args.first().filter(|path| !path.starts_with('-')) {
            return Some(Launch::Directory(label, path.into()));
        }
    }
    Some(Launch::Framework(label))
}

/// The package in `express@5` and `@nestjs/core@11`.
pub fn without_version(package: &str) -> &str {
    match package.rfind('@') {
        Some(at) if at > 0 => &package[..at],
        _ => package,
    }
}

/// Nitro builds `.output/server/index.mjs` and says for which framework in
/// `.output/nitro.json`.
fn nitro_build(program: &Program, script: &str) -> Option<Launch> {
    let script = program.resolve(script)?;
    let output = script.parent()?.parent()?;
    let build = read_json(&output.join("nitro.json"))?;
    let project = output.parent()?;
    (build["framework"]["name"] == "nuxt").then(|| Launch::Directory("Nuxt", project.into()))
}

#[cfg(test)]
mod tests {
    use std::path::Path;

    use crate::detect::fixture::{probe, probe_program, Fixture};

    #[test]
    fn launchers_in_a_package_name_their_framework() {
        let root = Fixture::new();
        for (command, label) in [
            ("node node_modules/nuxt/bin/nuxt.mjs dev", Some("Nuxt")),
            ("node node_modules/.bin/nuxi preview", Some("Nuxt")),
            (
                "node node_modules/@nuxt/cli/dist/dev/index.mjs",
                Some("Nuxt"),
            ),
            ("node node_modules/.bin/nuxt-module-build", None),
            ("node node_modules/astro/astro.js dev", Some("Astro")),
            ("node node_modules/.bin/astro preview", Some("Astro")),
            ("node tools/astro/astro.js dev", None),
            (
                "node node_modules/@remix-run/dev/dist/cli.js vite:dev",
                Some("Remix"),
            ),
            (
                "node node_modules/.bin/remix-serve build/server.js",
                Some("Remix"),
            ),
            ("node node_modules/.bin/react-router dev", None),
            (
                "node node_modules/fastify-cli/cli.js start -w app.js",
                Some("Fastify"),
            ),
            ("node node_modules/.bin/fastify generate api", None),
            (
                "node node_modules/webpack/bin/webpack.js serve",
                Some("webpack-dev-server"),
            ),
            (
                "node node_modules/.bin/webpack --hot serve",
                Some("webpack-dev-server"),
            ),
            (
                "node node_modules/.bin/webpack-dev-server --port 9000",
                Some("webpack-dev-server"),
            ),
            ("node node_modules/.bin/webpack --watch", None),
            (
                "node node_modules/storybook/dist/bin/dispatcher.js dev -p 6006",
                Some("Storybook"),
            ),
            (
                "node node_modules/storybook/index.js dev",
                Some("Storybook"),
            ),
            ("node node_modules/.bin/start-storybook", Some("Storybook")),
            ("node node_modules/.bin/storybook build", None),
        ] {
            assert_eq!(root.label(command), label, "{command}");
        }
    }

    /// pnpm, and npm on Windows, fill `.bin` with scripts that start a launcher by
    /// a path that leaves the folder again.
    #[test]
    fn a_path_out_of_the_bin_folder_leads_to_the_same_launcher() {
        let root = Fixture::new();
        for (launcher, label) in [
            ("nuxt/bin/nuxt.mjs dev", "Nuxt"),
            ("astro/astro.js dev", "Astro"),
            ("@remix-run/dev/dist/cli.js vite:dev", "Remix"),
            ("fastify-cli/cli.js start app.js", "Fastify"),
            ("webpack/bin/webpack.js serve", "webpack-dev-server"),
            ("storybook/dist/bin/dispatcher.js dev", "Storybook"),
            ("vite/bin/vite.js", "Vite"),
        ] {
            let windows = launcher.replace('/', "\\");
            for command in [
                format!("node /web/node_modules/.bin/../{launcher}"),
                format!(r"node C:\web\node_modules\.bin\\..\{windows}"),
            ] {
                assert_eq!(root.label(&command), Some(label), "{command}");
            }
        }
        let other = "node /web/node_modules/astro/../../tools/astro.js dev";
        assert_eq!(root.label(other), None);
    }

    #[test]
    fn typescript_runners_show_the_framework_of_their_program() {
        let root = Fixture::new();
        root.file("src/main.ts", "import { NestFactory } from '@nestjs/core';");
        root.file("src/seed.ts", "import { readFile } from 'node:fs';");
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
    fn a_nitro_build_belongs_to_the_framework_that_made_it() {
        let root = Fixture::new();
        root.file("site/package.json", r#"{"name":"site"}"#);
        root.file("site/.output/server/package.json", r#"{"name":"built"}"#);
        root.file("site/.output/server/index.mjs", "");
        for (framework, label) in [("nuxt", Some("Nuxt")), ("nitro", None)] {
            root.file(
                "site/.output/nitro.json",
                &format!(r#"{{"framework":{{"name":"{framework}"}}}}"#),
            );
            let service = probe(
                "node",
                &["node", ".output/server/index.mjs"],
                Some(&root.0.join("site")),
            );
            assert_eq!(service.framework, label, "{framework}");
            if label.is_some() {
                assert_eq!(service.project.as_deref(), Some("site"));
            }
        }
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
