//! Servers that a framework has built.

use crate::detect::project::read_json;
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
}
