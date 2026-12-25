//! `vize` hands its tool commands (dump, inspector, curator, doctor, lib,
//! plugin, repro, reduce) to the `vize-tools` executable beside it.
#![cfg(test)]
#![expect(clippy::disallowed_macros, reason = "fixtures use std strings")]
#![expect(clippy::disallowed_types, reason = "fixtures use std strings")]

use std::path::{Path, PathBuf};
use std::process::{Command, Output};

fn run(executable: &Path, args: &[&str]) -> Output {
    Command::new(executable).args(args).output().unwrap()
}

fn vize() -> &'static Path {
    Path::new(env!("CARGO_BIN_EXE_vize"))
}

fn tools() -> &'static Path {
    Path::new(env!("CARGO_BIN_EXE_vize-tools"))
}

#[test]
fn tool_commands_run_in_the_companion_with_its_exit_status() {
    // `repro` reports the unreadable folio itself and exits 2, so its exact
    // report proves the companion ran with the original arguments.
    let missing = Path::new(env!("CARGO_TARGET_TMPDIR")).join("no-such-repro.folio");
    let read_error = std::fs::read_to_string(&missing).unwrap_err();
    let output = run(vize(), &["repro", missing.to_str().unwrap()]);
    assert_eq!(
        (
            output.status.code(),
            String::from_utf8(output.stderr).unwrap(),
            output.stdout
        ),
        (
            Some(2),
            format!("repro: cannot read {}: {read_error}\n", missing.display()),
            Vec::new()
        )
    );
}

#[test]
fn tool_command_help_and_argument_errors_match_the_companion() {
    for args in [&["doctor", "--help"][..], &["dump", "--no-such-flag"][..]] {
        let from_vize = run(vize(), args);
        let from_tools = run(tools(), args);
        assert_eq!(
            (from_vize.status.code(), from_vize.stdout, from_vize.stderr),
            (
                from_tools.status.code(),
                from_tools.stdout,
                from_tools.stderr
            ),
            "{args:?}"
        );
    }
}

#[test]
fn a_missing_companion_is_an_explicit_error() {
    let dir = Path::new(env!("CARGO_TARGET_TMPDIR")).join("tool-companion-missing");
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let alone: PathBuf = dir.join(vize().file_name().unwrap());
    // A hard link keeps the multi-hundred-MB debug executable off the disk twice.
    if std::fs::hard_link(vize(), &alone).is_err() {
        std::fs::copy(vize(), &alone).unwrap();
    }
    let expected = std::fs::canonicalize(&dir).unwrap().join(if cfg!(windows) {
        "vize-tools.exe"
    } else {
        "vize-tools"
    });

    let output = run(&alone, &["repro", "x.folio"]);
    assert_eq!(
        (
            output.status.code(),
            String::from_utf8(output.stderr).unwrap(),
            output.stdout
        ),
        (
            Some(1),
            format!(
                "error: `vize repro` runs in the companion executable `{}`, which is missing at {}.\nReinstall Vize so both executables are installed side by side.\n",
                expected.file_name().unwrap().to_str().unwrap(),
                expected.display()
            ),
            Vec::new()
        )
    );

    // Commands linked into `vize` keep working without the companion.
    let version = run(&alone, &["--version"]);
    let linked = run(vize(), &["--version"]);
    assert_eq!(
        (version.status.code(), version.stdout),
        (linked.status.code(), linked.stdout)
    );
    std::fs::remove_dir_all(&dir).unwrap();
}
