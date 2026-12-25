//! How a line of arguments is read.

/// A command line taken apart. An option that is none of the switches takes the next word
/// along, unless that is an option too. So a server can be missed, but nobody's value is
/// taken for a port. A switch takes only `true` or `false`, as with .NET and Node. The other
/// tools have no use for such a word.
#[derive(Default)]
pub struct Line<'a> {
    pub words: Vec<&'a str>,
    /// Each with its value, which is empty if it has none.
    pub options: Vec<(&'a str, &'a str)>,
}

impl<'a> Line<'a> {
    /// For a tool that takes every option with one dash or with two.
    pub fn read(args: &[&'a str], switches: &[&str]) -> Self {
        Self::apart(args, switches, &[], false)
    }

    /// For a tool whose options with one dash are single letters. A value can stand right
    /// behind such a letter, as in `-p3000`. Each of `lists` takes every word up to the
    /// next option.
    pub fn with_letters(args: &[&'a str], switches: &[&str], lists: &[&str]) -> Self {
        Self::apart(args, switches, lists, true)
    }

    fn apart(args: &[&'a str], switches: &[&str], lists: &[&str], has_letters: bool) -> Self {
        let mut line = Self::default();
        let mut args = args.iter().copied().peekable();
        while let Some(arg) = args.next() {
            if arg == "--" {
                line.words.extend(args);
                break;
            }
            let Some(option) = arg.strip_prefix('-') else {
                line.words.push(arg);
                continue;
            };
            let (name, value) = match option.strip_prefix('-') {
                Some(option) => named(option),
                None if has_letters => line.letters(option, switches),
                None => named(option),
            };
            let is_switch = switches.contains(&name);
            let is_answer = |word: &str| {
                let answers = ["true", "false"];
                answers.iter().any(|one| word.eq_ignore_ascii_case(one))
            };
            let is_value = |word: &&str| !word.starts_with('-') && (!is_switch || is_answer(word));
            let mut next = || args.next_if(is_value);
            let value = value.or_else(&mut next).unwrap_or_default();
            line.options.push((name, value));
            if lists.contains(&name) {
                let more = std::iter::from_fn(next).map(|value| (name, value));
                line.options.extend(more);
            }
        }
        line
    }

    /// Several letters can share a dash. Keeps those that are switches, and returns the
    /// last one, which may have a value.
    fn letters(&mut self, mut letters: &'a str, switches: &[&str]) -> (&'a str, Option<&'a str>) {
        loop {
            let first = letters.chars().next().map_or(0, char::len_utf8);
            let (name, rest) = letters.split_at(first);
            if rest.is_empty() {
                return (name, None);
            }
            let value = rest.strip_prefix(['=', ':']);
            if value.is_some() || !switches.contains(&name) {
                return (name, Some(value.unwrap_or(rest)));
            }
            self.options.push((name, ""));
            letters = rest;
        }
    }

    /// Every value of the option with these names.
    pub fn all(&self, names: &[&str]) -> Vec<&'a str> {
        let options = self.options.iter();
        let is_meant = |(name, value): &(&str, &'a str)| names.contains(name).then_some(*value);
        options.filter_map(is_meant).collect()
    }

    /// The value of the option with these names. The last one counts.
    pub fn option(&self, names: &[&str]) -> Option<&'a str> {
        self.all(names).pop()
    }

    /// Whether the option with this name says something. A variable that is not set leaves it
    /// empty.
    pub fn has(&self, name: &str) -> bool {
        self.option(&[name]).is_some_and(|value| !value.is_empty())
    }

    /// Whether the switch with these names is on.
    pub fn is_on(&self, names: &[&str]) -> bool {
        // Go takes all of these for no.
        let is_no = |value: &str| {
            let no = ["false", "f", "0"];
            no.iter().any(|no| value.eq_ignore_ascii_case(no))
        };
        self.option(names).is_some_and(|value| !is_no(value))
    }
}

/// An option, and the value that comes with it as in `port=3000`.
fn named(option: &str) -> (&str, Option<&str>) {
    match option.split_once(['=', ':']) {
        Some((name, value)) => (name, Some(value)),
        None => (option, None),
    }
}
