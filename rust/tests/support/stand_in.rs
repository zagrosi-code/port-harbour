//! A program to start under the name of a tool, with the command line of that tool. The
//! test programs cannot take its place, as they refuse options that they do not know.

#[path = "port.rs"]
mod port;

use std::env;
use std::io::{self, Read};
use std::net::{SocketAddr, TcpStream};

fn main() {
    let port = env::var(port::PORT).expect("only a test starts this program");
    let port = port.parse().unwrap();
    if env::var_os("PORTHARBOUR_TEST_CLIENT").is_some() {
        let client = TcpStream::connect(("127.0.0.1", port)).unwrap();
        stay(client.local_addr().unwrap());
    } else {
        let listener = port::listen("127.0.0.1", port);
        stay(listener.local_addr().unwrap());
    }
}

/// Keeps the socket at `address` open until the test closes the input.
fn stay(address: SocketAddr) {
    port::announce(address);
    io::stdin().read_to_end(&mut Vec::new()).unwrap();
}
