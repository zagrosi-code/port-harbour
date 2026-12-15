//! Correlate an OS socket snapshot before non-listening rows are filtered out.

use std::collections::{HashMap, HashSet};
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};

use netstat2::{ProtocolSocketInfo, SocketInfo, TcpState};

#[derive(Default)]
pub struct Clients {
    counts: HashMap<(SocketAddr, u32), usize>,
    uncertain: HashSet<SocketAddr>,
}

fn owner(pids: &[u32]) -> Option<u32> {
    match pids {
        [pid] if *pid != 0 => Some(*pid),
        _ => None,
    }
}

impl Clients {
    pub fn from_sockets(sockets: &[SocketInfo]) -> Self {
        let mut result = Self::default();
        for socket in sockets {
            if let ProtocolSocketInfo::Tcp(tcp) = &socket.protocol_socket_info {
                if tcp.state == TcpState::Listen {
                    if let Some(pid) = owner(&socket.associated_pids) {
                        result
                            .counts
                            .insert((SocketAddr::new(tcp.local_addr, tcp.local_port), pid), 0);
                    }
                }
            }
        }
        let mut seen = HashSet::new();
        for socket in sockets {
            let ProtocolSocketInfo::Tcp(tcp) = &socket.protocol_socket_info else {
                continue;
            };
            if tcp.state != TcpState::Established {
                continue;
            }
            let local = SocketAddr::new(tcp.local_addr, tcp.local_port);
            let peer = SocketAddr::new(tcp.remote_addr, tcp.remote_port);
            let pid = owner(&socket.associated_pids);
            if !seen.insert((pid, local, peer)) {
                continue;
            }
            let wildcard_ip = if local.is_ipv6() {
                IpAddr::V6(Ipv6Addr::UNSPECIFIED)
            } else {
                IpAddr::V4(Ipv4Addr::UNSPECIFIED)
            };
            let wildcard = SocketAddr::new(wildcard_ip, local.port());
            if let Some(pid) = pid {
                // Prefer the exact binding over a wildcard on the same port.
                if let Some(n) = result.counts.get_mut(&(local, pid)) {
                    *n += 1;
                    continue;
                }
                if let Some(n) = result.counts.get_mut(&(wildcard, pid)) {
                    *n += 1;
                    continue;
                }
            }
            // A hidden or different owner (e.g. a forked worker) prevents a
            // confident count, including a claim that the listener is idle.
            result.uncertain.extend([local, wildcard]);
        }
        result
    }

    pub fn get(&self, address: SocketAddr, pids: &[u32]) -> Option<usize> {
        if self.uncertain.contains(&address) {
            return None;
        }
        self.counts.get(&(address, owner(pids)?)).copied()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use netstat2::TcpSocketInfo;

    fn tcp(bind: &str, pid: Option<u32>, state: TcpState, peer_port: u16) -> SocketInfo {
        let local: SocketAddr = bind.parse().unwrap();
        SocketInfo {
            protocol_socket_info: ProtocolSocketInfo::Tcp(TcpSocketInfo {
                local_addr: local.ip(),
                local_port: local.port(),
                remote_addr: local.ip(),
                remote_port: peer_port,
                state,
            }),
            associated_pids: pid.into_iter().collect(),
            #[cfg(any(target_os = "linux", target_os = "android"))]
            inode: 0,
            #[cfg(any(target_os = "linux", target_os = "android"))]
            uid: 0,
        }
    }

    #[test]
    fn exact_bind_then_same_family_wildcard_by_owner_ignore_duplicate_rows() {
        let a = "127.0.0.1:9000";
        let b = "0.0.0.0:9000";
        let v6 = "[::]:9000";
        let accepted = tcp(a, Some(7), TcpState::Established, 10000);
        let activity = Clients::from_sockets(&[
            tcp(a, Some(7), TcpState::Listen, 0),
            tcp(b, Some(7), TcpState::Listen, 0),
            tcp(b, Some(8), TcpState::Listen, 0),
            tcp(v6, Some(7), TcpState::Listen, 0),
            accepted.clone(),
            accepted,
            tcp("127.0.0.2:9000", Some(8), TcpState::Established, 10001),
            tcp(a, Some(7), TcpState::TimeWait, 10002),
        ]);
        assert_eq!(activity.get(a.parse().unwrap(), &[7]), Some(1));
        assert_eq!(activity.get(b.parse().unwrap(), &[7]), Some(0));
        assert_eq!(activity.get(b.parse().unwrap(), &[8]), Some(1));
        assert_eq!(activity.get(v6.parse().unwrap(), &[7]), Some(0));
        assert_eq!(activity.get(a.parse().unwrap(), &[]), None);
        assert_eq!(activity.get(a.parse().unwrap(), &[7, 8]), None);
    }

    #[test]
    fn missing_owner_means_unknown_on_compatible_addresses_only() {
        let activity = Clients::from_sockets(&[
            tcp("0.0.0.0:9000", Some(19), TcpState::Listen, 0),
            tcp("127.0.0.2:9000", Some(19), TcpState::Listen, 0),
            tcp("127.0.0.1:9000", None, TcpState::Established, 54),
        ]);
        assert_eq!(activity.get("0.0.0.0:9000".parse().unwrap(), &[19]), None);
        assert_eq!(
            activity.get("127.0.0.2:9000".parse().unwrap(), &[19]),
            Some(0)
        );
    }
}
