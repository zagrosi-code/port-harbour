//! One row of a scan: a socket and what is known of its process.

use serde::Serialize;

use crate::detect::Identity;
use crate::forward::{self, Forward};
use crate::load::Load;
use crate::tunnel::{self, Opening};

#[derive(Debug, Clone, Serialize)]
pub struct Conn {
    pub port: u16,
    pub proto: &'static str,
    pub state: String,
    pub pid: Option<u32>,
    pub process: String,
    pub user: String,
    pub local: String,
    pub remote: String,
    pub service: &'static str,
    pub ipv6: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub clients: Option<usize>,
    #[serde(flatten, serialize_with = "forward::on_the_wire")]
    pub forward: Option<Forward>,
    /// The tunnel that opens this listener.
    #[serde(flatten, serialize_with = "tunnel::on_the_wire")]
    pub opening: Option<Opening>,
    /// What the process is if it keeps a tunnel open, or a forward that this row does not show.
    /// Both end with it.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tunnel: Option<&'static str>,
    /// The setting that closes a database or a queue to the network.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub keep_local: Option<&'static str>,
    /// When a listener's process started, in Unix milliseconds.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub started_at: Option<u64>,
    /// The memory a listener's process occupied when `identity` was read, without those that it
    /// started.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub memory_bytes: Option<u64>,
    /// What a listener's process takes together with those that it started.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub load: Option<Load>,
    /// The container engine, in lower case, that the process belongs to.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub container_engine: Option<&'static str>,
    /// Tells a socket without a known process from the next one at its address. Only Linux
    /// numbers them.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub inode: Option<u32>,
    #[serde(flatten)]
    pub identity: Identity,
    /// Every process that holds the socket. `pid` is the first of them.
    #[serde(skip)]
    pub owners: Vec<u32>,
}

impl Conn {
    pub fn is_listener(&self) -> bool {
        self.proto == "TCP" && self.state == "LISTEN"
    }

    /// The address that it is bound to, without the port. IPv6 comes in brackets.
    pub fn host(&self) -> &str {
        self.local.rsplit_once(':').map_or("", |(host, _)| host)
    }

    pub fn proto_label(&self) -> String {
        if self.ipv6 {
            format!("{}6", self.proto)
        } else {
            self.proto.to_string()
        }
    }

    pub fn cpu_percent(&self) -> Option<u64> {
        self.load?.cpu_percent
    }

    /// What the port serves: a forward, a recognised server or, after a `~`, what
    /// usually has this port.
    pub fn service_label(&self) -> Option<String> {
        if let Some(route) = self.forward {
            return Some(match route.target_port {
                Some(port) => format!("{}→{}", route.kind, port),
                None => format!("{} fwd", route.kind),
            });
        }
        match self.identity.framework {
            Some(name) => Some(name.to_string()),
            None if self.service.is_empty() => None,
            None => Some(format!("~{}", self.service)),
        }
    }
}

#[cfg(test)]
pub mod sample {
    use serde_json::{json, Value};

    use super::Conn;
    use crate::detect::Identity;
    use crate::forward::Forward;
    use crate::load::Load;
    use crate::services::well_known;
    use crate::tunnel::{Guests, Opening};

    pub const GUESTS: [Guests; 5] = [
        Guests::Anybody,
        Guests::Unknown,
        Guests::Password,
        Guests::Token,
        Guests::Account,
    ];

    /// The rows of `tests/listeners.json`, each with the case that it is from.
    pub fn cases() -> Vec<(Conn, Value)> {
        let cases = include_str!("../tests/listeners.json");
        let cases: Vec<Value> = serde_json::from_str(cases).unwrap();
        let cases = cases.into_iter();
        cases.map(|case| (row(&case["row"]), case)).collect()
    }

    /// A listener as the shared tables write it, which is as the extension gets it.
    pub fn row(row: &Value) -> Conn {
        let text = |value: &Value| value.as_str().map(str::to_owned);
        let name = |value: &Value| text(value).map(|name| &*name.leak());
        let number = |value: &Value| value.as_u64().map(|port| port as u16);
        let forward = row.get("forward").or(row.get("relay"));
        let tool = name(&row["internet"]).or(name(&row["opened_by"]));
        let asks = |guests: &Guests| json!(guests.word()) == row["opened_to"];
        let guests = GUESTS.into_iter().find(asks).unwrap();
        let usual = listener(
            number(&row["port"]).unwrap_or(3000),
            row["project_root"].as_str(),
            row["project"].as_str().unwrap_or_default(),
            name(&row["framework"]).unwrap_or_default(),
        );
        Conn {
            proto: name(&row["proto"]).unwrap_or(usual.proto),
            state: text(&row["state"]).unwrap_or(usual.state),
            pid: row["pid"].as_u64().map(|pid| pid as u32),
            process: text(&row["process"]).unwrap_or(usual.process),
            local: text(&row["local"]).unwrap_or(usual.local),
            remote: text(&row["remote"]).unwrap_or(usual.remote),
            ipv6: row["ipv6"] == true,
            forward: forward.map(|forward| Forward {
                kind: name(&forward["kind"]).unwrap(),
                target_port: number(&forward["target_port"]),
            }),
            opening: tool.map(|tool| Opening { guests, tool }),
            tunnel: name(&row["tunnel"]),
            container_engine: name(&row["container_engine"]),
            ..usual
        }
    }

    /// A tunnel that lets anybody in.
    pub fn public(tool: &'static str) -> Option<Opening> {
        let guests = Guests::Anybody;
        Some(Opening { guests, tool })
    }

    pub fn load(megabytes: u64, cpu_percent: Option<u64>, processes: usize) -> Option<Load> {
        Some(Load {
            memory_bytes: megabytes * 1_000_000,
            cpu_percent,
            processes,
        })
    }

    pub fn listener(port: u16, root: Option<&str>, project: &str, framework: &'static str) -> Conn {
        Conn {
            port,
            proto: "TCP",
            state: "LISTEN".into(),
            pid: None,
            process: "node".into(),
            user: "?".into(),
            local: format!("127.0.0.1:{port}"),
            remote: "*:*".into(),
            service: well_known(port),
            ipv6: false,
            clients: None,
            forward: None,
            opening: None,
            tunnel: None,
            keep_local: None,
            started_at: None,
            memory_bytes: None,
            load: None,
            container_engine: None,
            inode: None,
            identity: Identity {
                project_root: root.map(Into::into),
                project: (!project.is_empty()).then(|| project.to_owned()),
                framework: (!framework.is_empty()).then_some(framework),
            },
            owners: Vec::new(),
        }
    }
}
