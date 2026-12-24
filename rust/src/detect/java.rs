//! Java launchers.

use super::{basename, Launch};

pub fn launch<'a>(mut args: &[&'a str]) -> Option<Launch<'a>> {
    let mut spring_classpath = false;
    while let Some((&arg, rest)) = args.split_first() {
        match arg {
            "-jar" => return Some(Launch::Entry(None, rest.first()?)),
            "-cp" | "-classpath" | "--class-path" => {
                let (&classpath, remaining) = rest.split_first()?;
                spring_classpath = classpath.split([':', ';']).any(|entry| {
                    basename(entry)
                        .strip_prefix("spring-boot-")
                        .is_some_and(|s| {
                            s.starts_with(|c: char| c.is_ascii_digit()) && s.ends_with(".jar")
                        })
                });
                args = remaining;
            }
            _ if arg.starts_with('-') => args = rest,
            _ if arg.starts_with("org.springframework.boot.") || spring_classpath => {
                return Some(Launch::Framework("Spring Boot"))
            }
            _ => return None,
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use crate::detect::fixture::{probe, Fixture};

    #[test]
    fn java_jar_uses_project_build_evidence() {
        let root = Fixture::new();
        root.file(
            "build.gradle.kts",
            r#"plugins { id("org.springframework.boot") }"#,
        );
        root.file("build/libs/api.jar", "");
        let service = probe(
            "java",
            &["java", "-jar", "build/libs/api.jar"],
            Some(&root.0),
        );
        assert_eq!(service.framework, Some("Spring Boot"));
        assert_eq!(service.project_root.as_deref(), Some(root.0.as_path()));
    }
}
