//! Match rows against typed text.

use crate::conn::Conn;
use crate::reach;

/// `f` is lower-case and trimmed.
pub fn match_filter(c: &Conn, f: &str) -> bool {
    c.process.to_lowercase().contains(f)
        || c.port.to_string().contains(f)
        || c.forward.is_some_and(|route| {
            "forward".contains(f)
                || route.kind.to_lowercase().contains(f)
                || route
                    .target_port
                    .is_some_and(|port| port.to_string().contains(f))
        })
        || c.clients
            .is_some_and(|n| (if n == 0 { "idle" } else { "connected" }).contains(f))
        || reach::of(c).is_some_and(|reach| reach.is_called(f))
        || c.proto.to_lowercase().contains(f)
        || c.state.to_lowercase().contains(f)
        || c.user.to_lowercase().contains(f)
        || c.local.to_lowercase().contains(f)
        || c.remote.to_lowercase().contains(f)
        || c.identity
            .project
            .as_deref()
            .is_some_and(|s| s.to_lowercase().contains(f))
        || c.identity
            .project_root
            .as_deref()
            .and_then(|root| root.to_str())
            .is_some_and(|s| s.to_lowercase().contains(f))
        || c.identity
            .framework
            .unwrap_or(c.service)
            .to_lowercase()
            .contains(f)
        || c.pid.map(|p| p.to_string().contains(f)).unwrap_or(false)
}
