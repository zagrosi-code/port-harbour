//! The port of a server that a test starts: how the server learns, takes and tells it.

use std::io::{self, ErrorKind, Write};
use std::net::{SocketAddr, TcpListener, UdpSocket};

/// The variable that names the port to a server.
pub const PORT: &str = "PORTHARBOUR_TEST_PORT";

/// Listens at `host` on `port` or, for 0, on a free one that no other program uses for
/// datagrams either. Browsers take many of those.
pub fn listen(host: &str, port: u16) -> TcpListener {
    loop {
        let listener = TcpListener::bind((host, port)).unwrap();
        let number = listener.local_addr().unwrap().port();
        let taken = ["0.0.0.0", "::"].iter().any(|host| {
            UdpSocket::bind((*host, number)).is_err_and(|e| e.kind() == ErrorKind::AddrInUse)
        });
        if port != 0 || !taken {
            return listener;
        }
    }
}

/// Tells the test which port a server has.
pub fn announce(address: SocketAddr) {
    let mut out = io::stdout();
    writeln!(out, "\nserving {}", address.port()).unwrap();
    out.flush().unwrap();
}
