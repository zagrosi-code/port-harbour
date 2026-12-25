//! The proxies of Google Cloud: for databases, for services on Cloud Run, and for virtual
//! machines behind its Identity-Aware Proxy.

use super::{port, Forwards};
use crate::program::Program;

/// Options that open a page of a database proxy itself, the option that moves the page to
/// another port, and its usual port.
const PAGES: [(&[&str], &str, u16); 3] = [
    (&["health-check", "prometheus"], "http-port", 9090),
    (&["debug", "quitquitquit"], "admin-port", 9091),
    // The first version of the proxy.
    (&["use_http_health_check"], "health_check_port", 8090),
];

/// What the proxies for databases do besides, and then they end by themselves.
const COMMANDS: [&str; 4] = ["completion", "help", "shutdown", "wait"];

pub fn read(program: &Program) -> Option<Forwards> {
    let databases = [
        ("cloud-sql-proxy", "Cloud SQL"),
        ("cloud_sql_proxy", "Cloud SQL"),
        ("alloydb-auth-proxy", "AlloyDB"),
    ];
    let args = program.args();
    if let Some((_, kind)) = databases
        .iter()
        .find(|(name, _)| program.is_release_of(name))
    {
        let is_command = args.first().is_some_and(|arg| COMMANDS.contains(arg));
        return (!is_command).then(|| Forwards {
            own_ports: own_ports(args),
            ..Forwards::all(kind, None)
        });
    }
    if program.is_release_of("cloud-run-proxy") {
        return Some(Forwards::all("Cloud Run", None));
    }
    machine(args)
}

fn own_ports(args: &[&str]) -> Vec<u16> {
    let is_on = |name: &&str| option(args, name).is_some_and(|value| value != "false");
    PAGES
        .iter()
        .filter(|(switches, _, _)| switches.iter().any(is_on))
        .filter_map(|&(_, moved, usual)| option(args, moved).map_or(Some(usual), port))
        .collect()
}

/// The value of the option `name`, or the word behind it, which is its value too unless it
/// is a switch.
fn option<'a>(args: &[&'a str], name: &str) -> Option<&'a str> {
    args.iter().enumerate().find_map(|(at, arg)| {
        let option = arg.strip_prefix("--").or(arg.strip_prefix('-'))?;
        match option.strip_prefix(name)? {
            "" => Some(args.get(at + 1).copied().unwrap_or_default()),
            value => value.strip_prefix('='),
        }
    })
}

/// `gcloud compute start-iap-tunnel MACHINE PORT`, a script in Python.
fn machine(args: &[&str]) -> Option<Forwards> {
    let is_gcloud = |arg: &&str| arg.replace('\\', "/").ends_with("/lib/gcloud.py");
    let args = &args[args.iter().position(is_gcloud)?..];
    let command = args.iter().position(|arg| *arg == "start-iap-tunnel")?;
    let group = args[..command].iter().rposition(|arg| *arg == "compute")?;
    // Only options, each with its value, can stand between the two.
    let is_option = |at: usize| args[at].starts_with('-') || args[at - 1].starts_with('-');
    if !(group + 1..command).all(is_option) || args.contains(&"--listen-on-stdin") {
        return None;
    }
    let args = &args[command + 1..];
    let mut before = "";
    let target = args.iter().find_map(|arg| {
        // The word behind an option can be its value.
        let is_value = before.starts_with('-') && !before.contains('=');
        before = arg;
        port(arg).filter(|_| !is_value)
    });
    Some(Forwards::all("gcloud", target))
}

#[cfg(test)]
mod tests {
    use crate::forward::sample::listener;

    #[test]
    fn a_database_proxy_forwards_everywhere_but_on_its_own_pages() {
        let v1 = "cloud_sql_proxy -instances=a:b:c=tcp:8080 -use_http_health_check";
        for (command, port, kind) in [
            ("cloud-sql-proxy a:b:c", 5432, Some("Cloud SQL")),
            (
                "cloud-sql-proxy.linux.amd64 --port 9090 a:b:c",
                9090,
                Some("Cloud SQL"),
            ),
            (
                "cloud-sql-proxy.x64.exe --health-check a:b:c",
                5432,
                Some("Cloud SQL"),
            ),
            ("cloud-sql-proxy --health-check a:b:c", 9090, None),
            (
                "cloud-sql-proxy --prometheus --http-port 8081 a:b:c",
                8081,
                None,
            ),
            (
                "cloud-sql-proxy --prometheus --http-port=8081 a:b:c",
                9090,
                Some("Cloud SQL"),
            ),
            (
                "cloud-sql-proxy --health-check=false a:b:c",
                9090,
                Some("Cloud SQL"),
            ),
            (
                "cloud-sql-proxy --debug --admin-port=7000 a:b:c",
                7000,
                None,
            ),
            ("cloud-sql-proxy --quitquitquit a:b:c", 9091, None),
            (v1, 8080, Some("Cloud SQL")),
            (v1, 8090, None),
            (
                "cloud_sql_proxy_x64.exe -instances=a:b:c=tcp:8090",
                8090,
                Some("Cloud SQL"),
            ),
            ("alloydb-auth-proxy projects/a", 5432, Some("AlloyDB")),
            (
                "alloydb-auth-proxy-x64.exe --health-check projects/a",
                9090,
                None,
            ),
            (
                "cloud-run-proxy -host https://app.invalid -bind 127.0.0.1:8080",
                8080,
                Some("Cloud Run"),
            ),
            ("cloud-sql-proxy-operator --health-check", 5432, None),
            ("cloud-sql-exporter --port 9090", 9090, None),
            ("psql cloud-sql-proxy", 5432, None),
        ] {
            let expected = kind.map(|kind| (kind, None));
            assert_eq!(listener(command, port), expected, "{command} at {port}");
        }
    }

    #[test]
    fn gcloud_forwards_to_a_machine_and_serves_pages_otherwise() {
        let gcloud = "python3.12 -S /opt/google-cloud-sdk/lib/gcloud.py";
        for (arguments, target) in [
            (
                "compute start-iap-tunnel vm 22 --local-host-port=localhost:8080",
                Some(22),
            ),
            (
                "beta compute start-iap-tunnel --zone a --project b vm 3389",
                Some(3389),
            ),
            (
                "--project 8080 compute start-iap-tunnel vm --zone a 22",
                Some(22),
            ),
            (
                "compute --project b --quiet start-iap-tunnel vm 22",
                Some(22),
            ),
            (
                "compute start-iap-tunnel vm --iap-tunnel-disable-connection-check 22",
                None,
            ),
        ] {
            let command = format!("{gcloud} {arguments}");
            assert_eq!(
                listener(&command, 8080),
                Some(("gcloud", target)),
                "{command}"
            );
        }
        let windows =
            r"python.exe C:\Cloud\google-cloud-sdk\lib\gcloud.py compute start-iap-tunnel vm 22";
        assert_eq!(listener(windows, 8080), Some(("gcloud", Some(22))));
        for command in [
            &*format!("{gcloud} auth login"),
            &format!("{gcloud} compute start-iap-tunnel vm 22 --listen-on-stdin"),
            &format!("{gcloud} compute ssh vm --tunnel-through-iap"),
            &format!("{gcloud} compute ssh vm --command start-iap-tunnel"),
            &format!("{gcloud} config set compute start-iap-tunnel=1"),
            "python3 gcloud.py compute start-iap-tunnel vm 22",
            "python3 -m http.server compute start-iap-tunnel",
        ] {
            assert_eq!(listener(command, 8080), None, "{command}");
        }
    }
}
