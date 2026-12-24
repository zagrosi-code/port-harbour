//! The processes with which container engines publish ports. Stopping one takes the
//! ports from running containers, or stops the containers too.

use super::Program;

/// What tells the engine of a program.
enum Evidence {
    /// Its name, because nothing else uses the program.
    Name(&'static str),
    /// Its arguments, because other tools use the program too.
    Arguments(fn(&[&str]) -> Option<&'static str>),
}

fn evidence(name: &str) -> Option<Evidence> {
    use Evidence::{Arguments, Name};
    Some(match name {
        "com.docker.backend" | "docker-proxy" | "dockerd" => Name("docker"),
        // Linux cuts the name of a process after 15 characters.
        "rootlesskit" | "docker-rootlesskit" | "docker-rootless" => Arguments(rootless),
        "slirp4netns" => Arguments(rootless),
        "pasta" | "pasta.avx2" | "passt" | "passt.avx2" => Arguments(pasta),
        "conmon" | "rootlessport" => Name("podman"),
        "gvproxy" => Arguments(gvproxy),
        "orbstack helper" => Name("orbstack"),
        // Only on Windows. Elsewhere Rancher Desktop and Colima start Lima.
        "host-switch" => Name("rancher desktop"),
        "limactl" => Name("lima"),
        _ => return None,
    })
}

/// Engines without root run on RootlessKit, which can leave the ports to a helper.
/// The arguments hold the path of the engine's start script or of its folder.
fn rootless(args: &[&str]) -> Option<&'static str> {
    [
        ("dockerd-rootless", "docker"),
        ("containerd-rootless", "containerd"),
    ]
    .into_iter()
    .find_map(|(path, engine)| args.iter().any(|arg| arg.contains(path)).then_some(engine))
}

/// Podman starts pasta without RootlessKit, and passes the network as its own word.
fn pasta(args: &[&str]) -> Option<&'static str> {
    rootless(args).or_else(|| args.contains(&"--netns").then_some("podman"))
}

fn gvproxy(args: &[&str]) -> Option<&'static str> {
    let podman = args.iter().any(|arg| arg.ends_with("/podman.sock"));
    podman.then_some("podman")
}

pub fn engine(program: &Program) -> Option<&'static str> {
    program.names.iter().find_map(|name| match evidence(name)? {
        Evidence::Name(engine) => Some(engine),
        Evidence::Arguments(engine) => engine(program.args()),
    })
}

/// Whether the name of a program leaves its engine to the arguments.
pub fn needs_arguments(name: &str) -> bool {
    matches!(evidence(name), Some(Evidence::Arguments(_)))
}

#[cfg(test)]
mod tests {
    use std::ffi::OsString;
    use std::path::Path;

    use crate::detect::container_engine;

    #[test]
    fn engines_answer_to_the_processes_that_publish_ports() {
        // One of the names has a space, so a bar separates the arguments.
        let engine = |command: &str| {
            let args: Vec<_> = command.split('|').map(OsString::from).collect();
            container_engine(args[0].to_str().unwrap(), None, &args)
        };
        for (expected, command, look_alike) in [
            ("docker", "com.docker.backend", "com.docker.build"),
            (
                "docker",
                r"C:\Docker\resources\com.docker.backend.exe",
                "com.docker.service.exe",
            ),
            (
                "docker",
                "/usr/bin/docker-proxy|-host-port|5432",
                "docker-compose|up",
            ),
            ("docker", "dockerd|-H|fd://", "docker|run|-p|5432:5432"),
            (
                "docker",
                "rootlesskit|--net=slirp4netns|/usr/bin/dockerd-rootless.sh",
                "rootlesskit|--net=slirp4netns|buildkitd",
            ),
            (
                "docker",
                "docker-rootlesskit|dockerd-rootless.sh",
                "docker-rootlesskit|bash",
            ),
            (
                "docker",
                "docker-rootless|dockerd-rootless.sh",
                "docker-rootless|bash",
            ),
            (
                "containerd",
                "rootlesskit|--net=slirp4netns|/usr/bin/containerd-rootless.sh",
                "rootlesskit|bash",
            ),
            (
                "docker",
                "pasta|--netns=/proc/9/root/run/user/1000/dockerd-rootless/netns",
                "pasta|--netns=/proc/9/root/tmp/rootlesskit1/netns",
            ),
            (
                "docker",
                "passt.avx2|--conf-path=/run/user/1000/dockerd-rootless/.pasta.sock|9",
                "passt.avx2|--conf-path=/tmp/rootlesskit1/.pasta.sock|9",
            ),
            (
                "docker",
                "slirp4netns|--api-socket|/run/user/1000/dockerd-rootless/.s4nn.sock|9|tap0",
                "slirp4netns|--api-socket|/tmp/rootlesskit1/.s4nn.sock|9|tap0",
            ),
            (
                "containerd",
                "slirp4netns|--api-socket|/run/user/1000/containerd-rootless/.s4nn.sock|9|tap0",
                "slirp4netns|9|tap0",
            ),
            ("podman", "/usr/libexec/podman/rootlessport", "podman|port"),
            ("podman", "conmon|--api-version|1", "conmonrs"),
            (
                "podman",
                "gvproxy.exe|-forward-dest|/run/user/1000/podman/podman.sock",
                "gvproxy.exe|-listen|unix:///tmp/vm.sock",
            ),
            (
                "podman",
                "pasta|--config-net|--netns|/run/user/1000/netns/a",
                "pasta|--config-net",
            ),
            ("podman", "pasta.avx2|--netns|a", "pasta.avx2"),
            ("podman", "passt|--netns|a", "passt|--socket|/tmp/vm"),
            ("podman", "passt.avx2|--netns|a", "passt.avx2|--netns-only"),
            ("orbstack", "OrbStack Helper|vmgr", "OrbStack"),
            ("rancher desktop", "host-switch.exe", "vm-switch"),
            ("lima", "limactl|hostagent", "lima-guestagent"),
        ] {
            assert_eq!(engine(command), Some(expected), "{command}");
            assert_eq!(engine(look_alike), None, "{look_alike}");
        }
        // A process can change its name, but not that of its executable.
        let exe = Path::new("/usr/bin/docker-proxy");
        assert_eq!(container_engine("proxy", Some(exe), &[]), Some("docker"));
    }
}
