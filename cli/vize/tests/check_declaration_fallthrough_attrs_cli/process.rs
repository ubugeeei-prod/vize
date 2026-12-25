//! Failure diagnosis for this one fixture; no native timing qualification.
use std::{
    io,
    process::{Command, Output},
};

#[cfg(not(target_os = "linux"))]
pub(super) struct Evidence;

#[cfg(not(target_os = "linux"))]
impl Evidence {
    pub(super) fn new() -> io::Result<Self> {
        Ok(Self)
    }
    pub(super) fn capture(&self, _: &str, _: &str, command: &mut Command) -> io::Result<Output> {
        command.output()
    }
}

#[cfg(target_os = "linux")]
mod linux;
#[cfg(target_os = "linux")]
pub(super) use linux::Evidence;
