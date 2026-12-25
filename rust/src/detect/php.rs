//! PHP's built-in server.

use super::{split_options, Launch, Runtime};
use crate::program::{basename, Program};

pub fn launch(program: &Program) -> Option<(Runtime, Launch)> {
    if !program.runs("php") {
        return None;
    }
    let valued = ["-S", "--server", "-t", "--docroot", "-c", "-d", "-z"];
    let (options, command) = split_options(program.args(), &valued, &[]);
    let value = |names: [&str; 2]| {
        let at = options.iter().position(|option| names.contains(option))?;
        options.get(at + 1)
    };
    value(["-S", "--server"])?;
    let laravel = command
        .first()
        .is_some_and(|router| is_laravel(program, router));
    let launch = match value(["-t", "--docroot"]) {
        _ if laravel => Launch::Framework("Laravel"),
        Some(root) => Launch::Directory("PHP", root.into()),
        None => Launch::Framework("PHP"),
    };
    Some((Runtime::Php, launch))
}

/// `artisan serve` passes the router that ships with Laravel, or the project's own.
fn is_laravel(program: &Program, router: &str) -> bool {
    let path = router.replace('\\', "/");
    if path.ends_with("/resources/server.php") {
        return path.contains("/laravel/framework/src/Illuminate/Foundation/");
    }
    basename(&path) == "server.php"
        && program
            .resolve(router)
            .is_some_and(|file| file.with_file_name("artisan").is_file())
}

#[cfg(test)]
mod tests {
    use crate::detect::fixture::{probe, Fixture};

    #[test]
    fn laravel_is_told_from_the_plain_server_by_its_router() {
        let root = Fixture::new();
        root.file("composer.json", r#"{"name":"laravel/laravel"}"#);
        root.file("public/index.php", "");
        root.file("old/artisan", "");
        root.file("old/server.php", "");
        root.file("other/server.php", "");
        let foundation = "vendor/laravel/framework/src/Illuminate/Foundation";
        for (command, label) in [
            (
                format!("php8.4 -S 127.0.0.1:8000 {foundation}/Console/../resources/server.php"),
                Some("Laravel"),
            ),
            (
                format!("php -S 127.0.0.1:8000 {foundation}/resources/server.php"),
                Some("Laravel"),
            ),
            (
                "php -S 127.0.0.1:8000 old/server.php".into(),
                Some("Laravel"),
            ),
            ("php -S 127.0.0.1:8000 other/server.php".into(), Some("PHP")),
            (
                "php -d display_errors=1 -S :8000 -t public".into(),
                Some("PHP"),
            ),
            ("php artisan serve".into(), None),
            ("php worker.php -S 127.0.0.1:8000".into(), None),
            ("php-fpm8.4 -S 127.0.0.1:8000".into(), None),
        ] {
            assert_eq!(root.label(&command), label, "{command}");
        }
        let site = probe(
            "php",
            &["php", "-S", "127.0.0.1:8000", "-t", "public"],
            Some(&root.0),
        );
        assert_eq!(site.project_root.as_deref(), Some(root.0.as_path()));
    }
}
