//! Programs on the Erlang virtual machine.

use super::{Launch, Runtime};
use crate::program::{plain, Program};

pub fn launch(program: &Program) -> Option<(Runtime, Launch)> {
    if !["beam.smp", "erl", "werl"]
        .iter()
        .any(|name| program.runs(name))
    {
        return None;
    }
    // The machine's own options end at `-extra`; Elixir puts its command there.
    let args = program.args();
    let extra = args.iter().position(|&arg| arg == "-extra");
    let (options, command) = args.split_at(extra.unwrap_or(args.len()));
    let launch = if options
        .windows(3)
        .any(|words| words == ["-s", "rabbit", "boot"])
    {
        Launch::Service("RabbitMQ")
    } else if command
        .windows(2)
        .any(|words| plain(words[0]) == "mix" && words[1] == "phx.server")
    {
        Launch::Framework("Phoenix")
    } else {
        return None;
    };
    Some((Runtime::Beam, launch))
}

#[cfg(test)]
mod tests {
    use crate::detect::fixture::Fixture;

    #[test]
    fn phoenix_and_rabbitmq_are_known_by_what_the_machine_starts() {
        let root = Fixture::new();
        root.file("mix.exs", "");
        let elixir = "beam.smp -- -root /usr/lib/erlang -- -noshell -s elixir start_cli -- -extra";
        for (command, label) in [
            (format!("{elixir} /usr/bin/mix phx.server"), Some("Phoenix")),
            (
                format!("{elixir} --no-halt +iex -S mix phx.server"),
                Some("Phoenix"),
            ),
            (format!("{elixir} /usr/bin/mix test phx.server"), None),
            (format!("{elixir} phx.server"), None),
            (
                "beam.smp -W w -- -root /usr/lib/erlang -- -noinput -s rabbit boot -boot start_sasl".into(),
                Some("RabbitMQ"),
            ),
            (
                "beam.smp -- -root /usr/lib/erlang -- -noshell -escript main rabbitmqctl_escript \
                 -extra /usr/sbin/rabbitmqctl -s rabbit boot"
                    .into(),
                None,
            ),
        ] {
            assert_eq!(root.label(&command), label, "{command}");
        }
    }
}
