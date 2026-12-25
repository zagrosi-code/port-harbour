//! The command line of `ssh`, for whoever looks for its forwards.

/// The options with a value, such as `('L', "9000:localhost:80")`, up to the command for the
/// other computer. An option that is not known could have one, so then there is no answer.
pub fn options<'a>(words: &[&'a str]) -> Option<Vec<(char, &'a str)>> {
    let mut args = words.iter().copied();
    let mut options = Vec::new();
    let mut saw_host = false;
    while let Some(arg) = args.next() {
        if arg == "--" {
            break;
        }
        let Some(flags) = arg.strip_prefix('-') else {
            if saw_host {
                break;
            } // Remaining words are the remote command.
            saw_host = true;
            continue;
        };
        for (i, flag) in flags.char_indices() {
            match flag {
                'L' | 'D' | 'B' | 'b' | 'c' | 'E' | 'e' | 'F' | 'I' | 'i' | 'J' | 'l' | 'm'
                | 'O' | 'o' | 'P' | 'p' | 'Q' | 'R' | 'S' | 'W' | 'w' => {
                    let rest = &flags[i + 1..];
                    let value = if rest.is_empty() { args.next()? } else { rest };
                    options.push((flag, value));
                    break;
                }
                c if "1246ACGKMNTVXYZafgknqstvxy".contains(c) => (),
                _ => return None,
            }
        }
    }
    Some(options)
}

/// What stands between the colons of a forward. One inside a bracketed IPv6 address is part
/// of that address.
pub fn fields(value: &str) -> Option<Vec<&str>> {
    let mut bracket = false;
    let fields = value
        .split(|c| match c {
            '[' => {
                bracket = true;
                false
            }
            ']' => {
                bracket = false;
                false
            }
            ':' => !bracket,
            _ => false,
        })
        .collect();
    (!bracket).then_some(fields)
}
