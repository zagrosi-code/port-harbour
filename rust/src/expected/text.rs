//! The text of a settings file, which is JSON with comments. `src/settingsText.ts` reads it
//! in the same way.

use serde_json::Value;

/// What a text says, or nothing if something in it makes no sense. Unlike in other JSON, a
/// comma may stand before a closing bracket.
pub fn value_of(text: &str) -> Option<Value> {
    let marks = marks_of(text)?;
    let mut plain = String::with_capacity(text.len());
    for (i, mark) in marks.iter().enumerate() {
        if *mark == "," && matches!(marks.get(i + 1), Some(&("}" | "]"))) {
            continue;
        }
        plain.push_str(mark);
        plain.push(' ');
    }
    serde_json::from_str(&plain).ok()
}

/// The brackets, colons, commas, quoted texts, numbers and words of a text.
fn marks_of(mut text: &str) -> Option<Vec<&str>> {
    let mut marks = Vec::new();
    while let Some(first) = text.chars().next() {
        let ends = |c: char| is_space(c) || is_bracket(c) || matches!(c, '"' | '/');
        let (mark, rest) = text.split_at(match first {
            '"' => quoted(text)?,
            '/' => comment(text)?,
            _ if ends(first) => first.len_utf8(),
            _ => text.find(ends).unwrap_or(text.len()),
        });
        if first != '/' && !is_space(first) {
            marks.push(mark);
        }
        text = rest;
    }
    Some(marks)
}

/// Where a quoted text ends, which has to be on the same line.
fn quoted(text: &str) -> Option<usize> {
    let mut letters = text.char_indices().skip(1);
    while let Some((at, letter)) = letters.next() {
        match letter {
            '"' => return Some(at + 1),
            '\r' | '\n' => return None,
            '\\' => {
                letters.next().filter(|(_, c)| !matches!(c, '\r' | '\n'))?;
            }
            _ => {}
        }
    }
    None
}

/// Where a comment ends.
fn comment(text: &str) -> Option<usize> {
    if text.starts_with("//") {
        return Some(text.find(['\r', '\n']).unwrap_or(text.len()));
    }
    let inside = text.strip_prefix("/*")?;
    inside.find("*/").map(|end| end + 4)
}

fn is_bracket(c: char) -> bool {
    matches!(c, '{' | '}' | '[' | ']' | ',' | ':')
}

/// The mark at the start of some files of Windows counts as a space too.
fn is_space(c: char) -> bool {
    c.is_whitespace() || c == '\u{feff}'
}
