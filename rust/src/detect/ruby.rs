//! Ruby launchers and process titles.

use super::project::read_text;
use super::{split_options, Launch, Runtime};
use crate::program::{plain, Program};

pub fn launch(program: &Program) -> Option<(Runtime, Launch)> {
    let label = if is_puma_title(program.title()) {
        "Puma"
    } else if program.runs("ruby") {
        command(program.args())?
    } else {
        return None;
    };
    let rails = label == "Puma"
        && program
            .resolve("config/application.rb")
            .and_then(|file| read_text(&file))
            .is_some_and(|text| text.contains("Rails::Application"));
    let label = if rails { "Rails" } else { label };
    Some((Runtime::Ruby, Launch::Framework(label)))
}

/// Puma writes `puma 6.6.0 (tcp://localhost:3000) [app]` over its arguments, and
/// `puma: cluster worker 0: 4101 [app]` over those of its workers.
fn is_puma_title(title: &str) -> bool {
    title.starts_with("puma: cluster worker ")
        || title.strip_prefix("puma ").is_some_and(|rest| {
            rest.starts_with(|c: char| c.is_ascii_digit()) && rest.contains(" (")
        })
}

fn command(args: &[&str]) -> Option<&'static str> {
    let (_, words) = split_options(args, &["-I", "-r", "-C", "-E"], &["-e"]);
    let (script, args) = words.split_first()?;
    match (plain(script).as_str(), args) {
        ("bundle", ["exec", args @ ..]) => command(args),
        ("puma", _) => Some("Puma"),
        ("rails", ["server" | "s", ..]) => Some("Rails"),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use crate::detect::fixture::{probe, Fixture};

    #[test]
    fn puma_and_rails_are_told_apart_by_the_application() {
        let rails = Fixture::new();
        rails.file("Gemfile", "");
        rails.file(
            "config/application.rb",
            "module Shop\n  class Application < Rails::Application\n  end\nend",
        );
        let rack = Fixture::new();
        rack.file("config.ru", "run ->(env) { [200, {}, []] }");
        rack.file("config/application.rb", "# Settings for Rails-like loading");

        for (args, on_rails, on_rack) in [
            (
                vec!["puma 6.6.0 (tcp://127.0.0.1:3000) [shop]"],
                Some("Rails"),
                Some("Puma"),
            ),
            (
                vec!["puma: cluster worker 0: 4101 [shop]"],
                Some("Rails"),
                Some("Puma"),
            ),
            (
                vec!["ruby", "bin/puma", "-C", "config/puma.rb"],
                Some("Rails"),
                Some("Puma"),
            ),
            (
                vec!["ruby", "/usr/bin/bundle", "exec", "puma"],
                Some("Rails"),
                Some("Puma"),
            ),
            (
                vec!["ruby", "bin/rails", "server"],
                Some("Rails"),
                Some("Rails"),
            ),
            (
                vec!["ruby", "-I", "lib", "bin/rails", "s", "-p", "3001"],
                Some("Rails"),
                Some("Rails"),
            ),
            (vec!["ruby", "bin/rails", "console", "server"], None, None),
            (vec!["sidekiq 7.3.0 shop [0 of 5 busy]"], None, None),
            (vec!["ruby", "puma.rb"], None, None),
            (vec!["puma-dev (tcp://127.0.0.1:3000)"], None, None),
        ] {
            for (root, label) in [(&rails, on_rails), (&rack, on_rack)] {
                let service = probe("ruby3.3", &args, Some(&root.0));
                assert_eq!(service.framework, label, "{args:?}");
                assert_eq!(service.project_root.is_some(), label.is_some());
            }
        }
    }
}
