//! macOS, asked by the calls that its own `ps` and `top` use. sysinfo reads the names and arguments
//! of a process each time, which takes ten times as long.

use std::io::Error;
use std::mem::MaybeUninit;
use std::ptr;
use std::time::Duration;

use libc::{c_int, pid_t, rusage_info_v1};

use super::{Missing, Table, Usage};

/// The question for `Short`, by its number in the system's `proc_info.h`. libc has the two only from
/// 0.2.187 on.
const SHORT: c_int = 13;
/// Goes with it to hear also about whoever has ended without its parent noticing yet.
const ENDED_TOO: u64 = 1;

/// The start of what the system tells anybody about any process, and the size of the rest.
#[repr(C)]
struct Short {
    pid: u32,
    parent: u32,
    group: u32,
    state: u32,
    rest: [u32; 12],
}

impl Short {
    fn of(pid: u32) -> Option<Self> {
        let mut short = MaybeUninit::<Self>::uninit();
        let size = size_of::<Self>() as c_int;
        let buffer = short.as_mut_ptr().cast();
        // SAFETY: the system writes at most `size` bytes, and `short` has as many.
        let written = unsafe { libc::proc_pidinfo(pid as c_int, SHORT, ENDED_TOO, buffer, size) };
        // SAFETY: the system has filled all of these plain numbers.
        (written == size).then(|| unsafe { short.assume_init() })
    }
}

pub struct Calls {
    /// How many units of processor time are a second. Apple's own processors have 24 million.
    second: Option<u64>,
}

impl Default for Calls {
    fn default() -> Self {
        let mut second = 0_u64;
        let mut size = size_of_val(&second);
        // SAFETY: the name ends with a zero, and the system writes at most `size` bytes into
        // `second`.
        let failed = unsafe {
            libc::sysctlbyname(
                c"hw.tbfrequency".as_ptr(),
                (&raw mut second).cast(),
                &mut size,
                ptr::null_mut(),
                0,
            )
        };
        Self {
            second: (failed == 0 && second > 0).then_some(second),
        }
    }
}

impl Table for Calls {
    fn all(&self) -> Vec<u32> {
        // SAFETY: without a buffer the system only counts, and adds some for those to come.
        let count = unsafe { libc::proc_listallpids(ptr::null_mut(), 0) };
        let mut pids: Vec<pid_t> = vec![0; usize::try_from(count).unwrap_or(0)];
        let size = size_of_val(pids.as_slice()) as c_int;
        // SAFETY: the system writes at most `size` bytes, and `pids` has as many.
        let count = unsafe { libc::proc_listallpids(pids.as_mut_ptr().cast(), size) };
        pids.truncate(usize::try_from(count).unwrap_or(0));
        pids.into_iter().map(|pid| pid as u32).collect()
    }

    fn parent(&self, pid: u32) -> Option<u32> {
        Short::of(pid).map(|short| short.parent)
    }

    fn usage(&self, pid: u32) -> Result<Usage, Missing> {
        let mut usage = MaybeUninit::<rusage_info_v1>::uninit();
        let buffer = usage.as_mut_ptr().cast();
        // SAFETY: this version of the question fills this version of the struct.
        let failed = unsafe { libc::proc_pid_rusage(pid as c_int, libc::RUSAGE_INFO_V1, buffer) };
        if failed != 0 {
            // It tells about the processes of other users to root only, even once they have ended.
            let is_refused = Error::last_os_error().raw_os_error() != Some(libc::ESRCH);
            let is_there = || Short::of(pid).is_some_and(|short| short.state != libc::SZOMB);
            return Err(if is_refused && is_there() {
                Missing::Hidden
            } else {
                Missing::Ended
            });
        }
        // SAFETY: the system has filled all of these plain numbers.
        let usage = unsafe { usage.assume_init() };
        let second = self.second.ok_or(Missing::Hidden)? as f64;
        let time = |units| Duration::from_secs_f64(units as f64 / second);
        Ok(Usage {
            // Unlike the resident size, this has what was compressed or swapped out, and little of
            // what others have too.
            memory: Some(usage.ri_phys_footprint).filter(|&size| size > 0),
            time: time(usage.ri_user_time + usage.ri_system_time),
            left_by_children: time(usage.ri_child_user_time + usage.ri_child_system_time),
        })
    }
}
