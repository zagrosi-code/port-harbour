//! Java launchers.

use super::{split_options, Launch, Runtime};
use crate::program::{basename, Program};

pub fn launch(program: &Program) -> Option<(Runtime, Launch)> {
    if !program.runs("java") && !program.runs("javaw") {
        return None;
    }
    let valued = [
        "-cp",
        "-classpath",
        "--class-path",
        "-p",
        "--module-path",
        "--upgrade-module-path",
        "--add-modules",
        "--limit-modules",
        "--add-opens",
        "--add-exports",
        "--add-reads",
        "--patch-module",
    ];
    let (options, command) = split_options(program.args(), &valued, &["-jar", "-m", "--module"]);
    let launch = match command {
        ["-jar", jar, ..] => Launch::Entry(None, jar.into()),
        ["-m" | "--module", module, ..] => main_class(module.rsplit('/').next()?)?,
        [main, ..] if !main.starts_with('-') => main_class(main)
            .or_else(|| has_spring_boot(options).then_some(Launch::Framework("Spring Boot")))?,
        _ => return None,
    };
    Some((Runtime::Java, launch))
}

fn main_class(name: &str) -> Option<Launch> {
    match name {
        "kafka.Kafka" => Some(Launch::Service("Kafka")),
        "org.elasticsearch.bootstrap.Elasticsearch" => Some(Launch::Service("Elasticsearch")),
        _ if name.starts_with("org.springframework.boot.") => {
            Some(Launch::Framework("Spring Boot"))
        }
        _ => None,
    }
}

fn has_spring_boot(options: &[&str]) -> bool {
    let classpath = options
        .iter()
        .rposition(|option| matches!(*option, "-cp" | "-classpath" | "--class-path"))
        .and_then(|at| options.get(at + 1));
    classpath.is_some_and(|classpath| {
        classpath.split([':', ';']).any(|entry| {
            basename(entry)
                .strip_prefix("spring-boot-")
                .is_some_and(|s| s.starts_with(|c: char| c.is_ascii_digit()) && s.ends_with(".jar"))
        })
    })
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

    #[test]
    fn brokers_and_search_servers_are_known_by_their_main_class() {
        for (command, label) in [
            (
                "java -Xmx1G -cp libs/kafka.jar kafka.Kafka config/server.properties",
                Some("Kafka"),
            ),
            (
                "java -cp libs/kafka.jar kafka.tools.ConsoleConsumer kafka.Kafka",
                None,
            ),
            (
                "java -cp libs/zookeeper.jar org.apache.zookeeper.server.quorum.QuorumPeerMain",
                None,
            ),
            (
                "java -cp lib/es.jar org.elasticsearch.bootstrap.Elasticsearch -d",
                Some("Elasticsearch"),
            ),
            (
                "java --module-path lib --add-modules=jdk.net --add-opens java.base/java.io=x \
                 -m org.elasticsearch.server/org.elasticsearch.bootstrap.Elasticsearch",
                Some("Elasticsearch"),
            ),
            (
                "java -cp lib/cli.jar org.elasticsearch.launcher.CliToolLauncher",
                None,
            ),
            (
                "java -cp lib/os.jar org.opensearch.bootstrap.OpenSearch",
                None,
            ),
        ] {
            let args: Vec<_> = command.split(' ').collect();
            let service = probe("java", &args, None);
            assert_eq!(service.framework, label, "{command}");
        }
    }
}
