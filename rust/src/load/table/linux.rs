//! Linux, which tells all of it in files. sysinfo would open those of every thread too.

use std::fs;
use std::io::ErrorKind;
use std::path::PathBuf;
use std::time::Duration;

use super::{Missing, Table, Usage};

pub struct Files {
    folder: PathBuf,
    page_bytes: u64,
    ticks_per_second: u64,
}

impl Default for Files {
    fn default() -> Self {
        // SAFETY: these ask for a number and touch nothing.
        let [page_bytes, ticks_per_second] =
            [libc::_SC_PAGESIZE, libc::_SC_CLK_TCK].map(|name| unsafe { libc::sysconf(name) });
        Self {
            folder: "/proc".into(),
            page_bytes: page_bytes as u64,
            ticks_per_second: ticks_per_second as u64,
        }
    }
}

/// One line about a process.
#[derive(Debug, PartialEq)]
struct Stat {
    has_ended: bool,
    parent: u32,
    ticks: u64,
    ticks_of_children: u64,
    pages: u64,
}

impl Files {
    fn stat(&self, pid: u32) -> Result<Stat, Missing> {
        let line = fs::read(self.folder.join(pid.to_string()).join("stat"));
        let line = line.map_err(|error| {
            let is_gone = error.kind() == ErrorKind::NotFound;
            // The other one comes if it ends after the file was opened.
            if is_gone || error.raw_os_error() == Some(libc::ESRCH) {
                Missing::Ended
            } else {
                // Anybody may read it, unless the folder is mounted with `hidepid`. Then nobody hears
                // who started a process of another user either, so a sum can lack it.
                Missing::Hidden
            }
        })?;
        parse(&line).ok_or(Missing::Hidden)
    }
}

impl Table for Files {
    fn all(&self) -> Vec<u32> {
        let files = fs::read_dir(&self.folder).into_iter().flatten().flatten();
        files
            .filter_map(|file| file.file_name().to_str()?.parse().ok())
            .collect()
    }

    fn parent(&self, pid: u32) -> Option<u32> {
        self.stat(pid).ok().map(|stat| stat.parent)
    }

    fn usage(&self, pid: u32) -> Result<Usage, Missing> {
        let second = self.ticks_per_second as f64;
        let time = |ticks| Duration::from_secs_f64(ticks as f64 / second);
        self.stat(pid).map(|stat| Usage {
            memory: (!stat.has_ended).then_some(stat.pages * self.page_bytes),
            time: time(stat.ticks),
            left_by_children: time(stat.ticks_of_children),
        })
    }
}

/// The name in brackets comes second and can hold anything, brackets and spaces too.
fn parse(line: &[u8]) -> Option<Stat> {
    let name = line.iter().rposition(|&byte| byte == b')')?;
    let line = std::str::from_utf8(&line[name + 1..]).ok()?;
    // The state is number 3 in the manual, and the first one here.
    let fields: Vec<_> = line.split_ascii_whitespace().collect();
    let field = |number: usize| fields.get(number - 3)?.parse::<u64>().ok();
    Some(Stat {
        has_ended: matches!(*fields.first()?, "Z" | "X"),
        parent: field(4)? as u32,
        ticks: field(14)? + field(15)?,
        ticks_of_children: field(16)? + field(17)?,
        pages: field(24)?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const LINE: &str = " S 41 4242 4242 0 -1 4194560 900 77 0 0 250 50 9 9 20 0 11 0 8800 \
                        1000000 3000 18446744073709551615 1 1 0 0 0 0 0 4096 17 0 0 0";

    #[test]
    fn a_name_can_hold_anything() {
        let stat = Stat {
            has_ended: false,
            parent: 41,
            ticks: 300,
            ticks_of_children: 18,
            pages: 3000,
        };
        for name in ["node", "a b", ":-) S 1 1", "t\u{e9}\n"] {
            let line = format!("4242 ({name}){LINE}");
            assert_eq!(parse(line.as_bytes()).as_ref(), Some(&stat), "{name}");
        }
        assert_eq!(
            parse(&[b"4242 (\xff\xfe)", LINE.as_bytes()].concat()),
            Some(stat)
        );
        for broken in ["", "4242 (node", "4242 (node) S 41", "4242 (node) S x 4242"] {
            assert_eq!(parse(broken.as_bytes()), None, "{broken}");
        }
    }

    /// Whoever is swapped out has no pages either.
    #[test]
    fn the_state_tells_who_has_ended() {
        let has_ended = |state: &str| {
            let line = format!("4242 (node){}", LINE.replacen('S', state, 1));
            parse(line.as_bytes()).unwrap().has_ended
        };
        assert_eq!(["R", "S", "D", "T"].map(has_ended), [false; 4]);
        assert_eq!(["Z", "X"].map(has_ended), [true; 2]);
    }

    #[test]
    fn processes_are_the_folders_with_a_number() {
        let folder = std::env::temp_dir().join(format!("harbour-proc-{}", std::process::id()));
        for name in ["4242", "77", "sys"] {
            fs::create_dir_all(folder.join(name)).unwrap();
        }
        fs::write(folder.join("4242/stat"), format!("4242 (node){LINE}")).unwrap();
        let files = Files {
            folder: folder.clone(),
            page_bytes: 4096,
            ticks_per_second: 100,
        };
        let mut all = files.all();
        all.sort_unstable();
        let [parent, no_parent] = [4242, 77].map(|pid| files.parent(pid));
        let [usage, ended] = [4242, 77].map(|pid| files.usage(pid));
        // It is there, but cannot be read or understood.
        fs::create_dir(folder.join("77/stat")).unwrap();
        fs::write(folder.join("4242/stat"), "4242 (node) S 41").unwrap();
        let unclear = [4242, 77].map(|pid| files.usage(pid));
        fs::remove_dir_all(folder).unwrap();

        assert_eq!(all, [77, 4242]);
        assert_eq!(unclear, [Err(Missing::Hidden); 2]);
        assert_eq!((parent, no_parent), (Some(41), None));
        let expected = Usage {
            memory: Some(12_288_000),
            time: Duration::from_secs(3),
            left_by_children: Duration::from_millis(180),
        };
        assert_eq!((usage, ended), (Ok(expected), Err(Missing::Ended)));
    }
}
