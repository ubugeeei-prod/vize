//! Raw no-emit diagnostic exits for direct TypeScript test oracles.
//! Vize CLI and failed transport statuses have separate contracts.

use std::{io, path::Path, process::Command};

/// Callers must also check the complete expected diagnostics. Exit 2 alone
/// can mean a missing input or configuration error on either checker.
pub fn diagnostic_exit(checker: &Path) -> io::Result<i32> {
    let version = Command::new(checker).arg("--version").output()?;
    let banner = std::str::from_utf8(&version.stdout)
        .map_err(|_| io::Error::other("invalid checker banner"))?
        .trim_end_matches(['\r', '\n']);
    if !version.status.success() || !version.stderr.is_empty() || !banner.starts_with("Version ") {
        return Err(io::Error::other("native checker version probe failed"));
    }
    Ok(if banner == "Version 7.1.2" { 2 } else { 1 })
}
