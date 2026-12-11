//! `vize` hands its tool commands (dump, inspector, curator, doctor, lib,
//! plugin, repro, reduce) to the `vize-tools` executable beside it.

use std::path::{Path, PathBuf};
use std::process::Command;

fn stderr(output: &std::process::Output) -> std::borrow::Cow<'_, str> {
    std::string::String::from_utf8_lossy(&output.stderr)
}

#[test]
fn tool_commands_run_in_the_companion_with_its_exit_status() {
    // `repro` reports the unreadable folio itself and exits 2; reaching that
    // message proves the companion ran with the original arguments.
    let missing = Path::new(env!("CARGO_TARGET_TMPDIR")).join("no-such-repro.folio");
    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .arg("repro")
        .arg(&missing)
        .output()
        .unwrap();
    assert_eq!(output.status.code(), Some(2), "{}", stderr(&output));
    assert!(
        stderr(&output).starts_with("repro: cannot read "),
        "{}",
        stderr(&output)
    );
}

#[test]
fn tool_command_help_and_argument_errors_come_from_vize_itself() {
    let help = Command::new(env!("CARGO_BIN_EXE_vize"))
        .args(["doctor", "--help"])
        .output()
        .unwrap();
    assert_eq!(help.status.code(), Some(0));
    assert!(std::string::String::from_utf8_lossy(&help.stdout).contains("Usage: vize doctor"));

    let error = Command::new(env!("CARGO_BIN_EXE_vize"))
        .args(["dump", "--no-such-flag"])
        .output()
        .unwrap();
    assert_eq!(error.status.code(), Some(2));
    assert!(
        stderr(&error).contains("Usage: vize dump"),
        "{}",
        stderr(&error)
    );
}

#[test]
fn a_missing_companion_is_an_explicit_error() {
    let dir = Path::new(env!("CARGO_TARGET_TMPDIR")).join("tool-companion-missing");
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let alone: PathBuf = dir.join(Path::new(env!("CARGO_BIN_EXE_vize")).file_name().unwrap());
    // A hard link keeps the multi-hundred-MB debug executable off the disk twice.
    if std::fs::hard_link(env!("CARGO_BIN_EXE_vize"), &alone).is_err() {
        std::fs::copy(env!("CARGO_BIN_EXE_vize"), &alone).unwrap();
    }

    let output = Command::new(&alone)
        .args(["curator", "--bogus-free-argument-check"])
        .output();
    let output = output.unwrap();
    // Argument validation still happens in `vize`.
    assert_eq!(output.status.code(), Some(2), "{}", stderr(&output));

    let output = Command::new(&alone)
        .args(["repro", "x.folio"])
        .output()
        .unwrap();
    assert_eq!(output.status.code(), Some(1), "{}", stderr(&output));
    let message = stderr(&output);
    assert!(
        message.starts_with("error: `vize repro` runs in the companion executable `vize-tools"),
        "{message}"
    );
    assert!(message.contains("Reinstall Vize"), "{message}");

    // Commands linked into `vize` keep working without the companion.
    let version = Command::new(&alone).arg("--version").output().unwrap();
    assert_eq!(version.status.code(), Some(0));
    std::fs::remove_dir_all(&dir).unwrap();
}
