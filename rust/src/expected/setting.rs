//! The setting that names the ports of a project. A stranger may have written it, so nothing
//! but ports and short names gets out of it.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use anyhow::{anyhow, Context, Result};

use super::text::{entries, marks_of, unquoted};
use super::{is_missing, read_file};
use crate::app::plain_path;

pub const SETTING: &str = "harbour.expectedPorts";
const EXAMPLE: &str = r#"{"3000": "Web app"}"#;

/// Far more than the settings of a project take.
const LARGEST: u64 = 512 * 1024;
/// More would fill the harbour.
const MOST_PORTS: usize = 50;
const MOST_FAULTS: usize = 50;
const LONGEST_NAME: usize = 40;
/// Of what should have been a port.
const LONGEST_KEY: usize = 20;

/// A port and what the project calls it, which can be nothing.
pub type Expected = (u16, String);

/// What the settings file of a project says about its ports.
#[derive(Debug)]
pub struct Setting {
    pub file: PathBuf,
    /// The folder that the file is about.
    pub folder: PathBuf,
    /// In the order of their numbers.
    pub ports: Vec<Expected>,
    /// What makes no sense and was left out.
    pub faults: Vec<String>,
}

impl Setting {
    /// Reads the settings file of `start` or of the nearest folder above it that has one.
    pub fn find(start: &Path) -> Result<Option<Self>> {
        for folder in start.ancestors() {
            let file = folder.join(".vscode").join("settings.json");
            let text = match read_file(&file, LARGEST) {
                Err(error) if is_missing(&error) => continue,
                read => read.with_context(|| format!("cannot read {}", plain_path(&file)))?,
            };
            let (ports, faults) = read(&text).ok_or_else(|| {
                let file = plain_path(&file);
                anyhow!("{file} is not valid JSON. Open it in VS Code to see where")
            })?;
            return Ok(Some(Self {
                folder: folder.to_owned(),
                file,
                ports,
                faults,
            }));
        }
        Ok(None)
    }
}

/// The ports in the text of a settings file, and what was left out. Nothing if the text
/// makes no sense.
pub(super) fn read(text: &str) -> Option<(Vec<Expected>, Vec<String>)> {
    let marks = marks_of(text)?;
    let mut settings = entries(&marks).into_iter();
    let mut ports = BTreeMap::new();
    let mut faults = Vec::new();
    let mut tell = |fault: String| {
        if faults.len() < MOST_FAULTS && !faults.contains(&fault) {
            faults.push(fault);
        }
    };
    match settings.find(|(name, _)| name == SETTING) {
        None | Some((_, ["null"])) => {}
        Some((_, value @ ["{", ..])) => {
            for (key, name) in entries(value) {
                let name = name.first().and_then(|mark| unquoted(mark));
                match (port_of(&key), name) {
                    (Some(port), Some(name)) => {
                        ports.insert(port, plain(&name, LONGEST_NAME));
                    }
                    (Some(port), None) => tell(format!("the name of {port} is not text")),
                    (None, _) => tell(format!("\"{}\" is not a port", plain(&key, LONGEST_KEY))),
                }
            }
        }
        Some(_) => tell(format!("the value, which has to look like {EXAMPLE}")),
    }
    if ports.len() > MOST_PORTS {
        faults.push(format!("all after the first {MOST_PORTS} ports"));
    }
    Some((ports.into_iter().take(MOST_PORTS).collect(), faults))
}

/// Names what was left out, if there is any. One message names only a few of them.
pub fn left_out(faults: &[String]) -> Option<String> {
    let named = faults.get(..3).unwrap_or(faults);
    let more = if named.len() < faults.len() {
        " and more"
    } else {
        ""
    };
    (!named.is_empty()).then(|| format!("left out of {SETTING}: {}{more}", named.join(", ")))
}

/// A port as people write it: a whole number from 1 to 65535.
fn port_of(key: &str) -> Option<u16> {
    let is_number = key.bytes().all(|c| c.is_ascii_digit()) && !key.starts_with('0');
    key.parse().ok().filter(|_| is_number)
}

/// Text from outside as one short line, as `plainText` in `src/text.ts` makes it.
fn plain(text: &str, longest: usize) -> String {
    let words = text.split(|c: char| c.is_whitespace() || c.is_control() || is_format(c));
    let words: Vec<_> = words.filter(|word| !word.is_empty()).collect();
    // VS Code would make a link and a sign of these.
    let line = words.join(" ").replace("](", "] (").replace("$(", "$ (");
    // JavaScript counts the longest characters twice.
    if line.encode_utf16().count() <= longest {
        return line;
    }
    let mut length = 0;
    let fits = |c: &char| {
        length += c.len_utf16();
        length < longest
    };
    line.chars().take_while(fits).chain(['…']).collect()
}

/// The characters that Unicode calls format characters. They have no look of their own.
fn is_format(c: char) -> bool {
    matches!(c,
        '\u{ad}' | '\u{600}'..='\u{605}' | '\u{61c}' | '\u{6dd}' | '\u{70f}'
        | '\u{890}'..='\u{891}' | '\u{8e2}' | '\u{180e}' | '\u{200b}'..='\u{200f}'
        | '\u{202a}'..='\u{202e}' | '\u{2060}'..='\u{2064}' | '\u{2066}'..='\u{206f}'
        | '\u{feff}' | '\u{fff9}'..='\u{fffb}' | '\u{110bd}' | '\u{110cd}'
        | '\u{13430}'..='\u{1343f}' | '\u{1bca0}'..='\u{1bca3}'
        | '\u{1d173}'..='\u{1d17a}' | '\u{e0001}' | '\u{e0020}'..='\u{e007f}')
}
