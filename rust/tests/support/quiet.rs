//! A program to start under the name of a tool whose service does the work. It holds no
//! socket, and only its name and its command line tell what it is for.

use std::io::{self, Read};

fn main() {
    println!("ready");
    // The test closes the input to end it.
    io::stdin().read_to_end(&mut Vec::new()).unwrap();
}
