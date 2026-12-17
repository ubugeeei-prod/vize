//! Hand commands to the companion executables beside `vize`.
//!
//! Diagnostics, inspection and repro tooling (`dump`, `inspector`, `curator`,
//! `doctor`, `lib`, `plugin`, `repro`, `reduce`) is linked only into
//! `vize-tools`, and the language server (`lsp`, and `ide` without an editor
//! subcommand) only into `vize-lsp`. Both ship next to `vize`. The `vize`
//! executable has already parsed and validated the command line with the same
//! definitions, so it passes the arguments through unchanged and the
//! companion's exit status becomes its own.

use std::path::PathBuf;
use std::process::Command;

use super::{LspCommand, ToolCommand};

/// An executable shipped beside `vize`, and how much of the command line it
/// takes: `vize-tools` parses the whole `vize` command line, `vize-lsp` only
/// the arguments after the subcommand.
struct Companion {
    executable: &'static str,
    skipped_arguments: usize,
}

const TOOLS: Companion = Companion {
    executable: if cfg!(windows) {
        "vize-tools.exe"
    } else {
        "vize-tools"
    },
    skipped_arguments: 1,
};

const LSP: Companion = Companion {
    executable: if cfg!(windows) {
        "vize-lsp.exe"
    } else {
        "vize-lsp"
    },
    skipped_arguments: 2,
};

pub(super) fn forward_tool(_: ToolCommand) {
    forward(&TOOLS);
}

pub(super) fn forward_lsp(_: LspCommand) {
    forward(&LSP);
}

fn forward(companion: &Companion) -> ! {
    let Some(path) = companion_path(companion.executable) else {
        missing(companion.executable, None);
    };
    if !path.is_file() {
        missing(companion.executable, Some(&path));
    }
    let mut command = Command::new(&path);
    command.args(std::env::args_os().skip(companion.skipped_arguments));
    let error = exec(command);
    eprintln!("error: could not start {}: {error}", path.display());
    std::process::exit(1);
}

/// The companion sits in the same directory as the running executable,
/// after resolving symlinks such as `node_modules/.bin` or package-manager
/// shims.
fn companion_path(executable: &str) -> Option<PathBuf> {
    let running = std::env::current_exe().ok()?;
    let running = std::fs::canonicalize(&running).unwrap_or(running);
    Some(running.with_file_name(executable))
}

fn missing(executable: &str, expected: Option<&std::path::Path>) -> ! {
    let command = std::env::args_os().nth(1).unwrap_or_default();
    match expected {
        Some(path) => eprintln!(
            "error: `vize {}` runs in the companion executable `{executable}`, which is missing at {}.\nReinstall Vize so both executables are installed side by side.",
            command.to_string_lossy(),
            path.display()
        ),
        None => eprintln!(
            "error: `vize {}` runs in the companion executable `{executable}`, but the location of the running `vize` executable is unknown.\nReinstall Vize so both executables are installed side by side.",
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
