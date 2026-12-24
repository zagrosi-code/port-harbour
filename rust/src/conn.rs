//! One row of a scan: a socket and what is known of its process.

use serde::Serialize;

use crate::detect::Identity;
use crate::forward::{on_the_wire, Forward};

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
    #[serde(flatten, serialize_with = "on_the_wire")]
    pub forward: Option<Forward>,
    /// The tool whose tunnel opens this listener to the internet.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub internet: Option<&'static str>,
    /// What the process is if it keeps a tunnel open, which ends with it.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tunnel: Option<&'static str>,
    /// When a listener's process started, in Unix milliseconds.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub started_at: Option<u64>,
    /// The memory a listener's process occupied when `identity` was read.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub memory_bytes: Option<u64>,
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
    pub fn proto_label(&self) -> String {
        if self.ipv6 {
            format!("{}6", self.proto)
        } else {
            self.proto.to_string()
        }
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
    use super::Conn;
    use crate::detect::Identity;
    use crate::services::well_known;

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
            internet: None,
            tunnel: None,
            started_at: None,
            memory_bytes: None,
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
