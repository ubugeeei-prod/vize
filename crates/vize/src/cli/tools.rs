//! Hand tool commands to the companion executable.
//!
//! Diagnostics, inspection and repro tooling (`dump`, `inspector`, `curator`,
//! `doctor`, `lib`, `plugin`, `repro`, `reduce`) is linked only into
//! `vize-tools`, which ships next to `vize`. The `vize` executable has already
//! parsed and validated the command line with the same definitions, so it
//! passes the original arguments through unchanged and the companion's exit
//! status becomes its own.

use std::ffi::OsString;
use std::path::PathBuf;
use std::process::Command;

use super::ToolCommand;

/// File name of the companion executable beside `vize`.
pub(crate) const EXECUTABLE: &str = if cfg!(windows) {
    "vize-tools.exe"
} else {
    "vize-tools"
};

pub(super) fn forward(_: ToolCommand) {
    let Some(companion) = companion_path() else {
        missing(None);
    };
    if !companion.is_file() {
        missing(Some(&companion));
    }
    let mut command = Command::new(&companion);
    command.args(std::env::args_os().skip(1));
    let error = exec(command);
    eprintln!("error: could not start {}: {error}", companion.display());
    std::process::exit(1);
}

/// The companion sits in the same directory as the running executable,
/// after resolving symlinks such as `node_modules/.bin` or package-manager
/// shims.
fn companion_path() -> Option<PathBuf> {
    let executable = std::env::current_exe().ok()?;
    let executable = std::fs::canonicalize(&executable).unwrap_or(executable);
    Some(executable.with_file_name(EXECUTABLE))
}

fn missing(expected: Option<&std::path::Path>) -> ! {
    let command = std::env::args_os().nth(1).unwrap_or_else(OsString::new);
    match expected {
        Some(path) => eprintln!(
            "error: `vize {}` runs in the companion executable `{EXECUTABLE}`, which is missing at {}.\nReinstall Vize so both executables are installed side by side.",
            command.to_string_lossy(),
            path.display()
        ),
        None => eprintln!(
            "error: `vize {}` runs in the companion executable `{EXECUTABLE}`, but the location of the running `vize` executable is unknown.\nReinstall Vize so both executables are installed side by side.",
            command.to_string_lossy()
        ),
    }
    std::process::exit(1);
}

/// Replace this process with the companion; returns only on failure.
#[cfg(unix)]
fn exec(mut command: Command) -> std::io::Error {
    use std::os::unix::process::CommandExt;
    command.exec()
}

/// Windows has no `exec`: run the companion with inherited stdio and exit
/// with its status.
#[cfg(not(unix))]
fn exec(mut command: Command) -> std::io::Error {
    match command.status() {
        Ok(status) => std::process::exit(status.code().unwrap_or(1)),
        Err(error) => error,
    }
}
