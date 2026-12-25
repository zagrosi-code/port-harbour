//! How a line of arguments is read.

/// A command line taken apart. An option that is none of the switches takes the next word
/// along, unless that is an option too. So a server can be missed, but nobody's value is
/// taken for a port.
pub struct Line<'a> {
    pub words: Vec<&'a str>,
    options: Vec<(&'a str, &'a str)>,
}

impl<'a> Line<'a> {
    pub fn read(args: &[&'a str], switches: &[&str]) -> Self {
        let mut args = args.iter().copied().peekable();
        let (mut words, mut options) = (Vec::new(), Vec::new());
        while let Some(arg) = args.next() {
            // Both tools also take their options with one dash.
            let Some(option) = arg.strip_prefix("--").or(arg.strip_prefix('-')) else {
                words.push(arg);
                continue;
            };
            let is_switch =
                switches.contains(&option) || args.peek().is_some_and(|next| next.starts_with('-'));
            options.push(match option.split_once('=') {
                Some(named) => named,
                None if is_switch => (option, ""),
                None => (option, args.next().unwrap_or_default()),
            });
        }
        Self { words, options }
    }

    /// The value of an option. The last one counts.
    pub fn option(&self, name: &str) -> Option<&'a str> {
        let mut options = self.options.iter().rev();
        options.find(|(option, _)| *option == name).map(|o| o.1)
    }
}
