//! The text of a settings file, which is JSON with comments. `src/settingsText.ts` reads it
//! in the same way. JavaScript also takes half a character, a number beyond all bounds and
//! any number of brackets, so `serde_json` only tells whether a text makes sense.

use std::collections::HashMap;

use serde::de::IgnoredAny;

/// The brackets, colons, commas, quoted texts, numbers and words of a text, or nothing if
/// something in it makes no sense. Unlike in other JSON, a comma may stand before a closing
/// bracket. A file can also be empty.
pub fn marks_of(mut text: &str) -> Option<Vec<&str>> {
    let mut marks = Vec::new();
    while let Some(first) = text.chars().next() {
        let ends = |c: char| is_space(c) || is_bracket(c) || matches!(c, '"' | '/');
        let (mark, rest) = text.split_at(match first {
            '"' => quoted(text)?,
            '/' => comment(text)?,
            _ if ends(first) => first.len_utf8(),
            _ => text.find(ends).unwrap_or(text.len()),
        });
        if matches!(mark, "}" | "]") && marks.last() == Some(&",") {
            marks.pop();
        }
        if first != '/' && !is_space(first) {
            marks.push(mark);
        }
        text = rest;
    }
    let is_sound = || serde_json::from_str::<IgnoredAny>(&marks.join(" ")).is_ok();
    (marks.is_empty() || is_sound()).then_some(marks)
}

/// The entries of an object, each with the marks of its value. Anything else has none. As in
/// JavaScript, the last one of a name counts, numbers come first by their size, and then all
/// others as they stand there.
pub fn entries<'m, 't>(object: &'m [&'t str]) -> Vec<(String, &'m [&'t str])> {
    let mut depth = 0;
    let inside = object.get(1..object.len().saturating_sub(1));
    let parts = inside.unwrap_or_default().split(|mark| {
        match *mark {
            "{" | "[" => depth += 1,
            "}" | "]" => depth -= 1,
            _ => {}
        }
        depth == 0 && *mark == ","
    });
    let mut found = HashMap::new();
    for (at, part) in parts.enumerate() {
        if let [name, ":", value @ ..] = part {
            let name = unquoted(name).unwrap_or_default();
            found.entry(name).or_insert((at, value)).1 = value;
        }
    }
    let mut entries: Vec<_> = found.into_iter().collect();
    entries.sort_by_key(|(name, (at, _))| match index_of(name) {
        Some(number) => (0, number),
        None => (1, *at),
    });
    let entries = entries.into_iter();
    entries.map(|(name, (_, value))| (name, value)).collect()
}

/// The number that a name is, if JavaScript takes it for the place in a list.
fn index_of(name: &str) -> Option<usize> {
    let number: usize = name.parse().ok()?;
    (number < u32::MAX as usize && number.to_string() == name).then_some(number)
}

/// What a quoted text says, or nothing for any other mark. Half a character becomes the sign
/// that a page shows for it.
pub fn unquoted(mark: &str) -> Option<String> {
    let inside = mark.strip_prefix('"')?.strip_suffix('"')?;
    let mut units: Vec<u16> = Vec::with_capacity(inside.len());
    let mut letters = inside.chars();
    while let Some(letter) = letters.next() {
        let letter = match letter {
            '\\' => match letters.next()? {
                'u' => {
                    let (number, rest) = letters.as_str().split_at_checked(4)?;
                    units.push(u16::from_str_radix(number, 16).ok()?);
                    letters = rest.chars();
                    continue;
                }
                'b' => '\u{8}',
                'f' => '\u{c}',
                'n' => '\n',
                'r' => '\r',
                't' => '\t',
                same => same,
            },
            same => same,
        };
        units.extend_from_slice(letter.encode_utf16(&mut [0; 2]));
    }
    Some(String::from_utf16_lossy(&units))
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

/// Whether JavaScript takes this for a space, such as the mark at the start of some files of
/// Windows.
fn is_space(c: char) -> bool {
    c == '\u{feff}' || c.is_whitespace() && c != '\u{85}'
}
