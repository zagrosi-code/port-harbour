//! Servers that a framework has built.

use crate::detect::project::{depends_on, read_json, LEVELS};
use crate::detect::Launch;
use crate::program::Program;

/// Nitro builds `.output/server/index.mjs` and says for which framework in
/// `.output/nitro.json`.
pub fn nitro_build(program: &Program, script: &str) -> Option<Launch> {
    let script = program.resolve(script)?;
    let output = script.parent()?.parent()?;
    let build = read_json(&output.join("nitro.json"))?;
    let project = output.parent()?;
    (build["framework"]["name"] == "nuxt").then(|| Launch::Directory("Nuxt", project.into()))
}

/// Astro builds `server/entry.mjs`, and SvelteKit a folder with `handler.js`. Only the
/// project around it can tell it from a file of the same name.
pub fn project_build(program: &Program, script: &str) -> Option<Launch> {
    let script = program.resolve(script)?;
    let folder = if script.is_dir() {
        &script
    } else {
        script.parent()?
    };
    let (package, label) = if script.ends_with("server/entry.mjs") {
        ("astro", "Astro")
    } else if folder.join("handler.js").is_file() {
        ("@sveltejs/adapter-node", "SvelteKit")
    } else {
        return None;
    };
    let mut folders = folder.ancestors().take(LEVELS);
    let project = folders.find(|folder| folder.join("package.json").is_file())?;
    let manifest = read_json(&project.join("package.json"))?;
    depends_on(&manifest, package).then(|| Launch::Directory(label, project.into()))
}

#[cfg(test)]
mod tests {
    use crate::detect::fixture::{probe, Fixture};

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
    fn builds_of_astro_and_sveltekit_belong_to_a_project_that_depends_on_them() {
        let root = Fixture::new();
        root.file("dist/server/entry.mjs", "");
        root.file("dist/server/other.mjs", "");
        root.file("build/index.js", "export * from './server/index.js';");
        root.file("build/handler.js", "");
        root.file("lib/index.js", "");
        for (dependencies, command, label) in [
            (
                r#""astro":"5""#,
                "node ./dist/server/entry.mjs",
                Some("Astro"),
            ),
            (r#""astro":"5""#, "node dist/server/other.mjs", None),
            (r#""express":"5""#, "node dist/server/entry.mjs", None),
            (
                r#""@sveltejs/adapter-node":"5""#,
                "node build",
                Some("SvelteKit"),
            ),
            (
                r#""@sveltejs/adapter-node":"5""#,
                "node -r dotenv/config build/index.js",
                Some("SvelteKit"),
            ),
            (r#""@sveltejs/adapter-node":"5""#, "node lib", None),
            (r#""express":"5""#, "node build", None),
        ] {
            root.file(
                "package.json",
                &format!(r#"{{"name":"site","devDependencies":{{{dependencies}}}}}"#),
            );
            let args: Vec<_> = command.split(' ').collect();
            let service = probe("node", &args, Some(&root.0));
            assert_eq!(service.framework, label, "{command} {dependencies}");
            assert_eq!(service.project.as_deref(), Some("site"));
        }
    }
}
