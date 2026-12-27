//! What the system tells about its processes.

#[cfg(any(target_os = "linux", all(test, target_os = "macos")))]
mod linux;
#[cfg(target_os = "macos")]
mod macos;
#[cfg(any(test, not(any(target_os = "linux", target_os = "macos"))))]
mod windows;

use std::time::Duration;

use sysinfo::System;

#[cfg(target_os = "linux")]
pub use linux::Files as SystemTable;
#[cfg(target_os = "macos")]
pub use macos::Calls as SystemTable;
#[cfg(not(any(target_os = "linux", target_os = "macos")))]
pub use windows::Taken as SystemTable;

/// What a process takes.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Usage {
    /// In bytes. Whoever has ended has none, even if its parent has not noticed yet.
    pub memory: Option<u64>,
    /// The time of all processors together that it had so far.
    pub time: Duration,
    /// The same of all below it that have ended.
    pub left_by_children: Duration,
}

/// Why there is no `Usage`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Missing {
    Ended,
    /// The system tells this user nothing about it.
    Hidden,
}

/// The parent of the first processes: the kernel, or nobody at all.
pub const NOBODY: u32 = 0;

pub trait Table: Default {
    /// Takes over what the scan has read of all processes, on a system where it does that.
    fn read(&mut self, _: &System) {}
    fn all(&self) -> Vec<u32>;
    /// `None` if the system does not tell.
    fn parent(&self, pid: u32) -> Option<u32>;
    fn usage(&self, pid: u32) -> Result<Usage, Missing>;
}

#[cfg(test)]
mod tests;
