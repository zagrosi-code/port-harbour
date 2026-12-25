//! Which of the sockets that a system lists are there, with lists that are made up.

use std::net::SocketAddr;

use anyhow::bail;
use netstat2::{ProtocolSocketInfo, TcpSocketInfo, TcpState, UdpSocketInfo};

use super::*;

const WEB: &str = "127.0.0.1:3000";

fn held(pid: u32, protocol_socket_info: ProtocolSocketInfo) -> SocketInfo {
    SocketInfo {
        protocol_socket_info,
        associated_pids: vec![pid],
        #[cfg(any(target_os = "linux", target_os = "android"))]
        inode: 0,
        #[cfg(any(target_os = "linux", target_os = "android"))]
        uid: 0,
    }
}

/// A listener at `address` that the process `pid` holds.
fn tcp(pid: u32, address: &str) -> SocketInfo {
    let local: SocketAddr = address.parse().unwrap();
    let nobody = SocketAddr::from(([0, 0, 0, 0], 0));
    held(
        pid,
        ProtocolSocketInfo::Tcp(TcpSocketInfo {
            local_addr: local.ip(),
            local_port: local.port(),
            remote_addr: nobody.ip(),
            remote_port: nobody.port(),
            state: TcpState::Listen,
        }),
    )
}

fn udp(pid: u32, port: u16) -> SocketInfo {
    held(
        pid,
        ProtocolSocketInfo::Udp(UdpSocketInfo {
            local_addr: [127, 0, 0, 1].into(),
            local_port: port,
        }),
    )
}

/// What is read when the system lists `looks` one after the other, and how often it was
/// asked.
fn read(sockets: &mut Sockets, looks: &[Vec<SocketInfo>]) -> (Vec<SocketInfo>, usize) {
    let mut asked = 0;
    let read = sockets.without_copies(|| {
        asked += 1;
        Ok(looks[asked - 1].clone())
    });
    (read.unwrap(), asked)
}

#[test]
fn a_copy_of_the_socket_before_it_belongs_to_nobody() {
    // The second process had a socket for datagrams, which closed while it was looked at.
    let first = vec![tcp(7, WEB), tcp(8, WEB), udp(9, 53)];
    for next in [vec![tcp(7, WEB), udp(8, 5000)], vec![tcp(7, WEB)], vec![]] {
        let looks = [first.clone(), next];
        let (sockets, asked) = read(&mut Sockets::default(), &looks);
        assert_eq!(sockets, [tcp(7, WEB), udp(9, 53)]);
        assert_eq!(asked, 2);
    }
    // It can go on opening and closing one, and the next process can do so too.
    let looks = [
        vec![tcp(7, WEB), tcp(8, WEB), tcp(9, WEB)],
        vec![tcp(7, WEB), tcp(8, WEB)],
        vec![tcp(7, WEB), udp(8, 5000), tcp(9, WEB)],
    ];
    assert_eq!(read(&mut Sockets::default(), &looks).0, [tcp(7, WEB)]);
}

#[test]
fn processes_that_share_a_socket_are_looked_at_again_only_once() {
    let mut sockets = Sockets::default();
    let shared = vec![tcp(7, WEB), tcp(8, WEB), tcp(9, WEB)];
    let looks = [shared.clone(), shared.clone(), shared.clone()];
    assert_eq!(read(&mut sockets, &looks), (shared.clone(), 3));
    assert_eq!(read(&mut sockets, &looks), (shared.clone(), 1));

    // A connection of one of them can come in between, and go again.
    let between = vec![
        tcp(7, WEB),
        udp(7, 5000),
        tcp(8, WEB),
        udp(8, 5001),
        tcp(9, WEB),
    ];
    for list in [between, shared.clone()] {
        let looks = [list.clone(), list.clone(), list.clone()];
        assert_eq!(read(&mut sockets, &looks), (list, 1));
    }

    // Whoever comes later has to show it too.
    let mut more = shared.clone();
    more.push(tcp(10, WEB));
    let looks = [more, shared.clone()];
    assert_eq!(read(&mut sockets, &looks), (shared.clone(), 2));

    // Once somebody has given it up, it is a new question.
    let left = vec![tcp(7, WEB), udp(8, 5000)];
    assert_eq!(read(&mut sockets, std::slice::from_ref(&left)), (left, 1));
    let looks = [vec![tcp(7, WEB), tcp(8, WEB)], vec![tcp(7, WEB)]];
    assert_eq!(read(&mut sockets, &looks), (vec![tcp(7, WEB)], 2));
}

#[test]
fn what_only_resembles_a_copy_needs_no_second_look() {
    for list in [
        // One process can hold a socket twice, and one at each kind of address.
        vec![tcp(7, WEB), tcp(7, WEB), tcp(8, "[::1]:3000")],
        // The ports of the two protocols are not the same ones.
        vec![tcp(7, WEB), udp(8, 3000)],
        // What was read in between would have been copied instead.
        vec![tcp(7, WEB), udp(8, 5000), tcp(9, WEB)],
        vec![],
    ] {
        let looks = [list.clone()];
        assert_eq!(read(&mut Sockets::default(), &looks), (list, 1));
    }
}

#[test]
fn a_system_that_cannot_be_asked_again_is_an_error() {
    let mut looks = vec![vec![tcp(7, WEB), tcp(8, WEB)]].into_iter();
    let read = Sockets::default().without_copies(|| match looks.next() {
        Some(look) => Ok(look),
        None => bail!("no more"),
    });
    assert_eq!(read.unwrap_err().to_string(), "no more");
}
