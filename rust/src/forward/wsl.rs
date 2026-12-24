//! Windows reaches the servers inside WSL through a relay for each port.

use super::Forwards;
use crate::program::Program;

pub fn read(program: &Program) -> Option<Forwards> {
    // The relay also plays a console, `0`, and carries a kernel debugger, `3`.
    let relays = |words: &[&str]| matches!(words, ["--mode", "1" | "2"]);
    (program.runs("wslrelay") && program.args().windows(2).any(relays))
        .then(|| Forwards::all("WSL", None))
}

#[cfg(test)]
mod tests {
    use crate::forward::sample::listener;

    #[test]
    fn wsl_relays_ports_in_two_of_its_modes() {
        for (command, kind) in [
            ("wslrelay.exe --mode 1 --vm-id 7", Some(("WSL", None))),
            ("wslrelay.exe --handle 9 --mode 2", Some(("WSL", None))),
            ("wslrelay.exe --mode 0", None),
            ("wslrelay.exe --mode 3 --port 50000", None),
            ("wslrelay.exe", None),
            ("wslhost.exe --mode 1", None),
        ] {
            assert_eq!(listener(command, 3000), kind, "{command}");
        }
    }
}
