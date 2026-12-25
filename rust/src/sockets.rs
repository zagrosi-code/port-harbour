//! The sockets of this computer, with the processes that hold them.

use anyhow::Result;
use netstat2::{get_sockets_info, AddressFamilyFlags, ProtocolFlags, SocketInfo};

/// How often a socket that looks like a copy has to be listed until it counts.
const LOOKS: usize = 3;

#[derive(Default)]
pub struct Sockets {
    /// Those that looked like a copy and are none, as of the last time.
    shared: Vec<SocketInfo>,
}

impl Sockets {
    pub fn read(&mut self) -> Result<Vec<SocketInfo>> {
        let look = || {
            let families = AddressFamilyFlags::IPV4 | AddressFamilyFlags::IPV6;
            let protocols = ProtocolFlags::TCP | ProtocolFlags::UDP;
            Ok(get_sockets_info(families, protocols)?)
        };
        if cfg!(target_os = "macos") {
            self.without_copies(look)
        } else {
            look()
        }
    }

    /// On macOS, netstat2 0.11.2 does not notice when a socket closes just before it is
    /// asked about. It lists the one before it once more then, as if the other process
    /// held it. Processes that share a socket look the same, but they do so every time.
    fn without_copies(
        &mut self,
        mut look: impl FnMut() -> Result<Vec<SocketInfo>>,
    ) -> Result<Vec<SocketInfo>> {
        let mut sockets = look()?;
        let alike = sockets.windows(2).filter(|pair| {
            pair[0].protocol_socket_info == pair[1].protocol_socket_info
                && pair[0].associated_pids != pair[1].associated_pids
        });
        let mut unclear: Vec<_> = alike
            .map(|pair| pair[1].clone())
            .filter(|socket| !self.shared.contains(socket))
            .collect();
        for _ in 1..LOOKS {
            if unclear.is_empty() {
                break;
            }
            let again = look()?;
            let (there, copies): (Vec<_>, Vec<_>) = unclear
                .into_iter()
                .partition(|socket| again.contains(socket));
            sockets.retain(|socket| !copies.contains(socket));
            unclear = there;
        }
        // Another socket can come between two that are alike, and go again.
        self.shared.retain(|socket| sockets.contains(socket));
        self.shared.extend(unclear);
        Ok(sockets)
    }
}

#[cfg(test)]
mod tests;
