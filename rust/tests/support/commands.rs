//! What the tests of the commands share.

use std::net::TcpListener;
use std::process::Output;

/// What a server has in its arguments and no command may print.
pub const SECRET: &str = "token-3f9a71c2";

pub fn text(bytes: &[u8]) -> String {
    String::from_utf8(bytes.to_vec()).unwrap()
}

pub fn code(output: &Output) -> Option<i32> {
    output.status.code()
}

pub fn free_port() -> u16 {
    let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
    listener.local_addr().unwrap().port()
}
