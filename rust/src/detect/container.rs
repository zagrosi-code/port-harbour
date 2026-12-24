//! The processes with which container engines publish ports. Stopping one takes the
//! ports from running containers, or stops the containers too.

use crate::program::{plain, Program};
use Evidence::{Arguments, Name};

/// What tells the engine of a program.
enum Evidence {
    /// Its name, because nothing else uses the program.
    Name(&'static str),
    /// One of `PATHS` in its arguments, or else what this function finds in them, because
    /// other tools use the program too.
    Arguments(fn(&[&str]) -> Option<&'static str>),
}

/// The programs of the engines, by their whole names in lower case.
const PROGRAMS: &[(&str, Evidence)] = &[
    ("com.docker.backend", Name("docker")),
    ("com.docker.vmnetd", Name("docker")),
    ("docker-proxy", Name("docker")),
    ("dockerd", Name("docker")),
    ("qemu-system-x86_64", Arguments(nothing)),
    ("qemu-system-aarch64", Arguments(nothing)),
    ("rootlesskit", Arguments(nothing)),
    ("docker-rootlesskit", Arguments(nothing)),
    ("slirp4netns", Arguments(nothing)),
    ("pasta", Arguments(pasta)),
    ("pasta.avx2", Arguments(pasta)),
    ("passt", Arguments(pasta)),
    ("passt.avx2", Arguments(pasta)),
    ("conmon", Name("podman")),
    ("rootlessport", Name("podman")),
    ("gvproxy", Arguments(gvproxy)),
    ("orbstack helper", Name("orbstack")),
    ("container-runtime-linux", Name("apple container")),
    // On Windows. Elsewhere Rancher Desktop starts Lima, and so does Colima.
    ("host-switch", Name("rancher desktop")),
    ("wsl-proxy", Name("rancher desktop")),
    ("limactl", Arguments(|_| Some("lima"))),
];

/// Parts of a path that belongs to one engine.
const PATHS: &[(&str, &str)] = &[
    // Engines without root run on RootlessKit, which can leave the ports to a helper. The
    // arguments hold the path of the engine's start script or of its folder.
    ("dockerd-rootless", "docker"),
    ("containerd-rootless", "containerd"),
    // Docker Desktop for Linux has a virtual machine of its own.
    ("/.docker/desktop/vms/", "docker"),
    ("/opt/docker-desktop/", "docker"),
    ("/libpod/", "podman"),
    ("/podman.sock", "podman"),
    ("/_lima/", "colima"),
    ("/rancher-desktop/lima/", "rancher desktop"),
];

fn nothing(_: &[&str]) -> Option<&'static str> {
    None
}

fn pasta(args: &[&str]) -> Option<&'static str> {
    // Podman passes the network as its own word. RootlessKit names the device in it.
    if args.contains(&"--netns") {
        return Some("podman");
    }
    let names_device = args.iter().any(|arg| arg.starts_with("--ns-ifname="));
    names_device.then_some("rootlesskit")
}

/// Under WSL, Podman talks to it over its input and output.
fn gvproxy(args: &[&str]) -> Option<&'static str> {
    args.contains(&"-listen-stdio=accept").then_some("podman")
}

/// The container engine that a process belongs to.
pub fn engine(program: &Program) -> Option<&'static str> {
    program.names.iter().find_map(|name| {
        let (_, evidence) = PROGRAMS.iter().find(|(known, _)| name == known)?;
        match evidence {
            Name(engine) => Some(*engine),
            Arguments(engine) => by_path(program.args()).or_else(|| engine(program.args())),
        }
    })
}

fn by_path(args: &[&str]) -> Option<&'static str> {
    let is_in_args = |part: &str| args.iter().any(|arg| arg.contains(part));
    let (_, engine) = PATHS.iter().find(|(part, _)| is_in_args(part))?;
    Some(engine)
}

/// Whether the name of a process leaves its engine open: only the arguments tell, or
/// Linux has cut the name after 15 characters, which other programs can share.
pub fn is_unclear(name: &str) -> bool {
    let name = plain(name);
    PROGRAMS
        .iter()
        .any(|(known, evidence)| match known.strip_prefix(&*name) {
            Some("") => matches!(evidence, Arguments(_)),
            Some(_) => name.len() == 15,
            None => false,
        })
}

#[cfg(test)]
mod tests {
    use std::ffi::OsString;
    use std::path::Path;

    use super::is_unclear;
    use crate::program::Program;

    #[test]
    fn engines_answer_to_the_processes_that_publish_ports() {
        // One of the names has a space, so a bar separates the arguments.
        let engine = |command: &str| {
            let args: Vec<_> = command.split('|').map(OsString::from).collect();
            super::engine(&Program::new(args[0].to_str().unwrap(), None, &args, None))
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
            (
                "colima",
                "limactl|hostagent|--pidfile|/home/dev/.colima/_lima/colima/ha.pid",
                "colima|daemon",
            ),
            (
                "rancher desktop",
                "limactl|hostagent|--pidfile|/home/dev/.local/share/rancher-desktop/lima/0/ha.pid",
                "rdctl|start",
            ),
            ("rancher desktop", "wsl-proxy", "wslrelay.exe|--mode|1"),
            ("docker", "com.docker.vmnetd", "com.docker.diagnose"),
            (
                "docker",
                "qemu-system-x86_64|-drive|file=/home/dev/.docker/desktop/vms/0/data/Docker.raw",
                "qemu-system-x86_64|-drive|file=/home/dev/vms/debian.img",
            ),
            (
                "docker",
                "qemu-system-aarch64|-kernel|/opt/docker-desktop/linuxkit/kernel",
                "qemu-system-aarch64|-kernel|vmlinuz",
            ),
            (
                "rootlesskit",
                "pasta|--ns-ifname=tap0|--netns=/proc/9/root/tmp/rootlesskit1/netns",
                "pasta|--netns=/tmp/netns",
            ),
            (
                "podman",
                "slirp4netns|--api-socket|/run/user/1000/libpod/tmp/a.net|9|tap0",
                "slirp4netns|--api-socket|/tmp/a.net|9|tap0",
            ),
            (
                "podman",
                "gvproxy.exe|-mtu|1500|-listen-stdio=accept",
                "gvproxy.exe|-mtu|1500|-listen|vsock://:1024",
            ),
            (
                "apple container",
                "container-runtime-linux|start|--uuid|web",
                "container|run|web",
            ),
        ] {
            assert_eq!(engine(command), Some(expected), "{command}");
            assert_eq!(engine(look_alike), None, "{look_alike}");
        }
    }

    #[test]
    fn some_names_leave_the_engine_open() {
        // Linux cuts the name of a process, not that of its executable.
        let engine =
            |name, exe: &str| super::engine(&Program::new(name, Some(Path::new(exe)), &[], None));
        let cut = "com.docker.back";
        assert_eq!(engine(cut, "/opt/com.docker.backend"), Some("docker"));
        assert_eq!(engine(cut, "/opt/com.docker.backup"), None);
        for name in [
            cut,
            "docker-rootless",
            "rootlesskit",
            "gvproxy.exe",
            "limactl",
            "qemu-system-x86",
        ] {
            assert!(is_unclear(name), "{name}");
        }
        // No other process costs a look at its path and arguments.
        for name in [
            "com.docker.backend",
            "com.docker.bac",
            "com.docker.backup",
            "OrbStack Helper",
            "dockerd",
            "docker",
            "node",
            "",
        ] {
            assert!(!is_unclear(name), "{name}");
        }
    }
}
