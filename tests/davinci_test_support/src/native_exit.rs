//! Raw no-emit diagnostic exits for direct TypeScript test oracles.
//! Vize CLI and failed transport statuses have separate contracts.

use std::{io, path::Path, process::Command};

/// Callers must also check the complete expected diagnostics. Exit 2 alone
/// can mean a missing input or configuration error on either checker.
pub fn diagnostic_exit(checker: &Path) -> io::Result<i32> {
    probe(checker, None)
}

/// A historical capture's publisher consumes the complete 7.0.2 packet.
/// Live project controls also exercise the qualified 7.1.2 compiler.
pub fn project_diagnostic_exit(checker: &Path, capture: &str) -> io::Result<i32> {
    probe(checker, Some(capture))
}

fn probe(checker: &Path, capture: Option<&str>) -> io::Result<i32> {
    let version = Command::new(checker).arg("--version").output()?;
    let banner = std::str::from_utf8(&version.stdout)
        .map_err(|_| io::Error::other("invalid checker banner"))?
        .trim_end_matches(['\r', '\n']);
    if !version.status.success() || !version.stderr.is_empty() || !banner.starts_with("Version ") {
        return Err(io::Error::other("native checker version probe failed"));
    }
    if let Some(key) = capture
        && banner != "Version 7.0.2"
        && (banner != "Version 7.1.2" || std::env::var_os(key).is_some())
    {
        return Err(io::Error::other(
            "unqualified project checker or historical capture",
        ));
    }
    Ok(if banner == "Version 7.1.2" { 2 } else { 1 })
}
