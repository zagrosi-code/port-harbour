//! `wait`: until a TCP port opens or is free.

use std::thread::sleep;
use std::time::{Duration, Instant};

use anyhow::Result;
#[cfg(not(target_os = "linux"))]
use netstat2::iterate_sockets_info as sockets;
// On Linux, naming the owners means reading the open files of every process.
#[cfg(target_os = "linux")]
use netstat2::iterate_sockets_info_without_pids as sockets;
use netstat2::{AddressFamilyFlags, ProtocolFlags, ProtocolSocketInfo, TcpState};
use serde_json::json;

use super::{complain, say, Outcome};

const POLL: Duration = Duration::from_millis(200);

pub fn run(port: u16, free: bool, timeout: Duration, json: bool) -> Result<Outcome> {
    let started = Instant::now();
    let mut open = is_open(port)?;
    while open == free {
        let left = timeout.saturating_sub(started.elapsed());
        if left.is_zero() {
            break;
        }
        sleep(left.min(POLL));
        open = is_open(port)?;
    }
    let timed_out = open == free;
    let state = if open { "open" } else { "free" };
    if json {
        let result = json!({
            "port": port,
            "open": open,
            "timed_out": timed_out,
            "waited_ms": started.elapsed().as_millis() as u64,
        });
        say(&result.to_string())?;
    } else if timed_out {
        complain(&format!("port {port} is still {state}"));
    } else {
        say(&format!("port {port} is {state}"))?;
    }
    Ok(if timed_out {
        Outcome::Nothing
    } else {
        Outcome::Done
    })
}

fn is_open(port: u16) -> Result<bool> {
    let families = AddressFamilyFlags::IPV4 | AddressFamilyFlags::IPV6;
    for socket in sockets(families, ProtocolFlags::TCP)? {
        if let ProtocolSocketInfo::Tcp(tcp) = socket?.protocol_socket_info {
            if tcp.state == TcpState::Listen && tcp.local_port == port {
                return Ok(true);
            }
        }
    }
    Ok(answers(port))
}

/// macOS does not show the sockets of other users, so ask such a port itself.
#[cfg(target_os = "macos")]
fn answers(port: u16) -> bool {
    use std::net::{Ipv4Addr, Ipv6Addr, SocketAddr, TcpStream};
    let hosts = [
        SocketAddr::from((Ipv4Addr::LOCALHOST, port)),
        SocketAddr::from((Ipv6Addr::LOCALHOST, port)),
    ];
    hosts.iter().any(|host| {
        // Without a listener, a connection can end up at its own socket.
        TcpStream::connect_timeout(host, POLL)
            .is_ok_and(|stream| stream.local_addr().is_ok_and(|own| own != *host))
    })
}

#[cfg(not(target_os = "macos"))]
fn answers(_port: u16) -> bool {
    false
}

#[cfg(all(test, target_os = "macos"))]
mod tests {
    use super::*;
    use std::net::{TcpListener, TcpStream};

    /// A busy computer can answer late, and a process that another test starts holds a copy of
    /// the listener for a moment. So this asks for a while.
    fn comes_to_answer(port: u16, expected: bool) -> bool {
        (0..100).any(|_| {
            sleep(Duration::from_millis(20));
            answers(port) == expected
        })
    }

    #[test]
    fn a_port_answers_while_something_listens_on_a_loopback_address() {
        for (host, other) in [("127.0.0.1", "::1"), ("::1", "127.0.0.1")] {
            let (listener, port) = loop {
                let listener = TcpListener::bind((host, 0)).unwrap();
                let port = listener.local_addr().unwrap().port();
                // Another program can listen on the same number at the other address.
                if TcpStream::connect((other, port)).is_err() {
                    break (listener, port);
                }
            };
            assert!(comes_to_answer(port, true), "{host}");
            drop(listener);
            assert!(comes_to_answer(port, false), "{host}");
        }
    }
}
