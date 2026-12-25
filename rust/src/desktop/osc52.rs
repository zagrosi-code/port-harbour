//! The way to a clipboard through the terminal, which runs where the user is.

use std::io::{self, Write};

/// Asks `terminal` to put `text` into the clipboard of its computer, by OSC 52. Whether it
/// does, it never says.
pub fn send(terminal: &mut dyn Write, text: &str) -> io::Result<()> {
    write!(terminal, "\x1b]52;c;{}\x07", base64(text.as_bytes()))?;
    terminal.flush()
}

fn base64(bytes: &[u8]) -> String {
    const DIGITS: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut text = String::new();
    // Four digits stand for three bytes.
    for part in bytes.chunks(3) {
        let bits = (0..3).fold(0, |bits, i| {
            bits << 8 | usize::from(*part.get(i).unwrap_or(&0))
        });
        for i in 0..4 {
            let digit = DIGITS[bits >> (18 - 6 * i) & 63];
            text.push(if i > part.len() { '=' } else { digit.into() });
        }
    }
    text
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_the_terminal_gets_is_written_in_base64() {
        for (text, written) in [
            ("", ""),
            ("f", "Zg=="),
            ("fo", "Zm8="),
            ("foo", "Zm9v"),
            ("foob", "Zm9vYg=="),
            ("fooba", "Zm9vYmE="),
            ("foobar", "Zm9vYmFy"),
            ("[::1]:3000", "Wzo6MV06MzAwMA=="),
            ("\u{7ff}\u{fbff}~?>", "37/vr79+Pz4="),
        ] {
            assert_eq!(base64(text.as_bytes()), written, "{text}");
        }
    }
}
