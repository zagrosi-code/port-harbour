//! Servers known by their own executable.

use crate::program::Program;

pub fn label(program: &Program) -> Option<&'static str> {
    let args = program.args();
    program.names.iter().find_map(|name| {
        Some(match name.as_str() {
            "postgres" | "postmaster" => "PostgreSQL",
            "mongod" | "mongos" => "MongoDB",
            "redis-server" => "Redis",
            // MariaDB also installs its server under the name it replaced.
            "mysqld" if in_mariadb_folder(program) => "MariaDB",
            "mysqld" => "MySQL",
            "mariadbd" => "MariaDB",
            "memcached" => "Memcached",
            "nginx" => "nginx",
            "minio" if args.contains(&"server") => "MinIO",
            "ollama" if matches!(args, ["serve" | "start" | "runner", ..]) => "Ollama",
            _ => return None,
        })
    })
}

fn in_mariadb_folder(program: &Program) -> bool {
    let exe = program.exe.as_deref().and_then(|exe| exe.to_str());
    exe.is_some_and(|exe| {
        exe.split(['/', '\\'])
            .any(|part| part.to_ascii_lowercase().starts_with("mariadb"))
    })
}

#[cfg(test)]
mod tests {
    use std::path::Path;

    use crate::detect::fixture::probe_program;

    #[test]
    fn servers_answer_to_their_own_executable_only() {
        let label = |exe: &str, command: &str| {
            let args: Vec<_> = command.split(' ').collect();
            probe_program(args[0], Some(Path::new(exe)), &args, None).framework
        };
        for (exe, command, expected) in [
            ("/usr/sbin/mysqld", "mysqld --user=mysql", Some("MySQL")),
            // Distributions keep the old name as a link to the new server.
            ("/usr/sbin/mariadbd", "mysqld", Some("MariaDB")),
            (
                r"C:\Program Files\MariaDB 11.4\bin\mysqld.exe",
                "mysqld.exe",
                Some("MariaDB"),
            ),
            ("/usr/bin/mysql", "mysql -h db", None),
            ("/usr/bin/mariadb", "mariadb", None),
            ("/usr/local/bin/mysqld_exporter", "mysqld_exporter", None),
            ("/usr/bin/dash", "sh /usr/bin/mysqld_safe", None),
            ("/usr/bin/redis-check-rdb", "redis-server", Some("Redis")),
            (
                "/usr/bin/memcached",
                "memcached -p 11211",
                Some("Memcached"),
            ),
            ("/usr/bin/memcached_exporter", "memcached_exporter", None),
            (
                "/usr/sbin/nginx",
                "nginx: master process nginx",
                Some("nginx"),
            ),
            (
                "/usr/bin/nginx-prometheus-exporter",
                "nginx-prometheus-exporter",
                None,
            ),
            ("/usr/local/bin/minio", "minio server /data", Some("MinIO")),
            ("/usr/local/bin/mc", "mc admin info minio server", None),
            ("/usr/local/bin/ollama", "ollama serve", Some("Ollama")),
            (
                "/usr/local/bin/ollama",
                "ollama runner --port 49200",
                Some("Ollama"),
            ),
            ("/usr/local/bin/ollama", "ollama run serve", None),
        ] {
            assert_eq!(label(exe, command), expected, "{command}");
        }
    }
}
