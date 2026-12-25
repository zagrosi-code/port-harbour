//! Text on the screen. Names, folders and messages come from other programs, so all of
//! it is cleaned here and measured in the columns that a terminal gives it.

use ratatui::style::Style;
use ratatui::text::Span;
use serde_json::Value;

/// What stands for a character that must not reach the terminal.
const UNSAFE: char = '\u{fffd}';

/// Characters without a look of their own that join or change their neighbours:
/// joiners, invisible operators, variation selectors, skin tones and tags. Terminals
/// disagree about the width of what they make.
fn is_joiner(c: char) -> bool {
    matches!(c,
        '\u{ad}' | '\u{34f}' | '\u{180b}'..='\u{180f}' | '\u{200b}'..='\u{200d}'
        | '\u{2060}'..='\u{2064}' | '\u{fe00}'..='\u{fe0f}' | '\u{feff}'
        | '\u{1f3fb}'..='\u{1f3ff}' | '\u{e0000}'..='\u{e0fff}')
}

/// Control characters, line separators and marks that turn the text after them around.
fn is_unsafe(c: char) -> bool {
    c.is_control()
        || matches!(c,
            '\u{61c}' | '\u{200e}' | '\u{200f}' | '\u{2028}'..='\u{202e}'
            | '\u{2066}'..='\u{206f}' | '\u{fff9}'..='\u{fffb}')
}

/// The columns that `text` takes once it is clean.
pub fn width(text: &str) -> usize {
    let mut width = 0;
    parts(text, |_, columns| width += columns);
    width
}

/// Calls `each` with every character of `text`, together with the marks on it, and its
/// columns.
fn parts(text: &str, mut each: impl FnMut(&str, usize)) {
    for part in Span::raw(text).styled_graphemes(Style::default()) {
        each(part.symbol, Span::raw(part.symbol).width());
    }
}

/// `text` as it may be shown. It keeps one width, whether a terminal measures single
/// characters or what they form together.
pub fn clean(text: &str) -> String {
    let shown: String = text
        .chars()
        .filter(|c| !is_joiner(*c))
        .map(|c| if is_unsafe(c) { UNSAFE } else { c })
        .collect();
    if shown.is_ascii() {
        return shown;
    }
    let columns = |c: &char| Span::raw(&*c.encode_utf8(&mut [0; 4])).width();
    let mut clean = String::with_capacity(shown.len());
    parts(&shown, |part, width| {
        let sum: usize = part.chars().map(|c| columns(&c)).sum();
        // No writing system needs more marks than this on one character.
        if width > 0 && width == sum && part.chars().count() <= 8 {
            clean.push_str(part);
        } else {
            clean.extend(part.chars().next().filter(|c| columns(c) > 0));
        }
    });
    clean
}

/// `value` as JSON that a terminal may show. What is unsafe there only stands in quoted text,
/// where its number says the same to every program.
pub fn json_text(value: &Value) -> String {
    let json = value.to_string();
    let mut text = String::with_capacity(json.len());
    for c in json.chars() {
        if is_unsafe(c) {
            text += &format!("\\u{:04x}", u32::from(c));
        } else {
            text.push(c);
        }
    }
    text
}

/// `text` in at most `max` columns. A sign shows that the end is missing.
pub fn cut(text: &str, max: usize) -> String {
    shorten(text, max, false)
}

/// `text` in at most `max` columns. A sign shows that the start is missing: the end of a
/// folder says more.
pub fn cut_start(text: &str, max: usize) -> String {
    shorten(text, max, true)
}

fn shorten(text: &str, max: usize, from_start: bool) -> String {
    let text = clean(text);
    let total = width(&text);
    if total <= max {
        return text;
    }
    let Some(room) = max.checked_sub(1) else {
        return String::new();
    };
    let mut kept = String::with_capacity(text.len());
    let mut at = 0;
    parts(&text, |part, columns| {
        let fits = if from_start {
            at + room >= total
        } else {
            at + columns <= room
        };
        if fits {
            kept.push_str(part);
        }
        at += columns;
    });
    if from_start {
        format!("…{kept}")
    } else {
        kept + "…"
    }
}

/// `text` in lines of at most `max` columns. They end between words where that is
/// possible.
pub fn wrap(text: &str, max: usize) -> Vec<String> {
    let mut lines: Vec<String> = Vec::new();
    for word in clean(text).split(' ') {
        match lines.last_mut() {
            Some(line) if width(line) + 1 + width(word) <= max => {
                line.push(' ');
                line.push_str(word);
            }
            _ => {
                let mut line = String::new();
                parts(word, |part, columns| {
                    if !line.is_empty() && width(&line) + columns > max {
                        lines.push(std::mem::take(&mut line));
                    }
                    line.push_str(part);
                });
                lines.push(line);
            }
        }
    }
    lines
}

/// `text` in exactly `columns` columns.
pub fn cell(text: &str, columns: usize) -> String {
    let mut text = cut(text, columns);
    let missing = columns - width(&text);
    text.extend(std::iter::repeat_n(' ', missing));
    text
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_harmless_characters_are_shown() {
        for (text, shown) in [
            ("plain-name_1.2", "plain-name_1.2"),
            (
                "evil\u{1b}[2J\u{7}\r\n\u{9b}2J",
                "evil\u{fffd}[2J\u{fffd}\u{fffd}\u{fffd}\u{fffd}2J",
            ),
            ("safe\u{202e}gnp.exe\u{2066}", "safe\u{fffd}gnp.exe\u{fffd}"),
            ("a\u{200b}b\u{ad}c\u{feff}", "abc"),
            // Marks stay with their letter, but not alone or in heaps.
            ("cafe\u{301}", "cafe\u{301}"),
            ("\u{301}x", "x"),
            (&format!("z{}", "\u{335}".repeat(40)), "z"),
            // Letters that are written from the right stay as they are.
            (
                "\u{5e9}\u{5dc}\u{5d5}\u{5dd}",
                "\u{5e9}\u{5dc}\u{5d5}\u{5dd}",
            ),
            ("한글 日本語", "한글 日本語"),
            // Some terminals draw these as one picture, others as several.
            ("\u{1f469}\u{200d}\u{1f4bb}", "\u{1f469}\u{1f4bb}"),
            ("\u{1f44d}\u{1f3fd}", "\u{1f44d}"),
            ("\u{2764}\u{fe0f}", "\u{2764}"),
        ] {
            assert_eq!(clean(text), shown, "{text:?}");
        }
    }

    #[test]
    fn json_says_the_same_without_unsafe_characters() {
        let name = "evil\u{1b}[2J\u{7f}\u{9b}2J\u{202e}gnp.exe \u{2028}";
        let value = serde_json::json!({ name: [name, "日本語 \u{1f680}", 7, null] });
        let text = json_text(&value);
        assert!(!text.contains(is_unsafe), "{text}");
        assert!(text.contains("\\u007f\\u009b2J\\u202egnp"), "{text}");
        assert!(text.contains("日本語 \u{1f680}"), "{text}");
        assert_eq!(serde_json::from_str::<Value>(&text).unwrap(), value);
    }

    #[test]
    fn text_is_cut_by_columns() {
        for (text, max, end, start) in [
            ("harbour", 7, "harbour", "harbour"),
            ("harbour", 6, "harbo…", "…rbour"),
            ("日本語", 6, "日本語", "日本語"),
            // Half of a wide character does not fit.
            ("日本語", 5, "日本…", "…本語"),
            ("日本語", 4, "日…", "…語"),
            ("cafe\u{301}s", 4, "caf…", "…fe\u{301}s"),
            ("harbour", 1, "…", "…"),
            ("harbour", 0, "", ""),
        ] {
            assert_eq!(cut(text, max), end, "{text} {max}");
            assert_eq!(cut_start(text, max), start, "{text} {max}");
        }
        assert_eq!(cell("日本語", 4), "日… ");
        assert_eq!(cell("e\u{301}", 3), "e\u{301}  ");
    }

    #[test]
    fn text_is_wrapped_between_words() {
        for (text, max, lines) in [
            ("copied", 20, vec!["copied"]),
            ("no desktop here", 10, vec!["no desktop", "here"]),
            (
                "at http://localhost:3000",
                21,
                vec!["at", "http://localhost:3000"],
            ),
            ("a long-name b", 5, vec!["a", "long-", "name", "b"]),
            ("日本語 ab", 5, vec!["日本", "語 ab"]),
            ("evil\u{1b}[2J", 9, vec!["evil\u{fffd}[2J"]),
        ] {
            assert_eq!(wrap(text, max), lines, "{text} {max}");
        }
    }
}
