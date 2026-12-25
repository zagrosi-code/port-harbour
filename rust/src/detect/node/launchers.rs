//! The scripts with which packages start a server.

use crate::detect::Launch;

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
    (
        "node_modules/@react-router/dev/bin.cjs",
        "React Router",
        &["dev"],
    ),
    (
        "node_modules/@react-router/dev/bin.js",
        "React Router",
        &["dev"],
    ),
    ("node_modules/.bin/react-router", "React Router", &["dev"]),
    (
        "node_modules/@react-router/serve/bin.cjs",
        "React Router",
        &[],
    ),
    (
        "node_modules/@react-router/serve/bin.js",
        "React Router",
        &[],
    ),
    ("node_modules/.bin/react-router-serve", "React Router", &[]),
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

/// Whether a script runs the TypeScript program behind it.
pub fn runs_typescript(script: &str) -> bool {
    TYPESCRIPT.iter().any(|runner| leads_to(script, runner))
}

/// Whether a script is the file `end` of any project.
pub fn leads_to(script: &str, end: &str) -> bool {
    ends_in(&straight(script), end)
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

/// The same for a path that is straight.
fn ends_in(path: &str, end: &str) -> bool {
    path.strip_suffix(end)
        .is_some_and(|start| start.is_empty() || start.ends_with('/'))
}

/// The launcher that a script is, and what it serves.
pub(super) fn launcher(script: &str, args: &[&str]) -> Option<Launch> {
    let path = match script.strip_prefix("npm:") {
        // Deno runs the command of a package that is not installed.
        Some(package) => format!("node_modules/.bin/{}", without_version(package)),
        None => straight(script),
    };
    let command = args.iter().find(|arg| !arg.starts_with('-'));
    let &(_, label, _) = LAUNCHERS.iter().find(|(end, _, commands)| {
        ends_in(&path, end)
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

#[cfg(test)]
mod tests {
    use crate::detect::fixture::Fixture;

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
            (
                "node node_modules/.bin/react-router dev",
                Some("React Router"),
            ),
            (
                "node node_modules/@react-router/dev/bin.cjs dev --port 5174",
                Some("React Router"),
            ),
            ("node node_modules/@react-router/dev/bin.js build", None),
            ("node node_modules/.bin/react-router typegen", None),
            (
                "node node_modules/.bin/react-router-serve ./build/server/index.js",
                Some("React Router"),
            ),
            (
                "node node_modules/@react-router/serve/bin.cjs build/server/index.js",
                Some("React Router"),
            ),
            ("node node_modules/react-router/bin.js dev", None),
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
}
