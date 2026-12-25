//! `vize lsp` hands its arguments to the `vize-lsp` executable beside it,
//! which editors start directly.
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

fn vize_lsp() -> &'static Path {
    Path::new(env!("CARGO_BIN_EXE_vize-lsp"))
}

#[test]
fn the_language_server_reports_the_cli_version() {
    let cli = String::from_utf8(run(vize(), &["--version"]).stdout).unwrap();
    let server = run(vize_lsp(), &["--version"]);
    assert_eq!(
        (
            server.status.code(),
            String::from_utf8(server.stdout).unwrap()
        ),
        (Some(0), cli.replacen("vize ", "vize-lsp ", 1))
    );
}

#[test]
fn lsp_argument_errors_are_reported_before_forwarding() {
    let output = run(vize(), &["lsp", "--token-file", "token"]);
    let stderr = String::from_utf8(output.stderr).unwrap();
    assert_eq!(
        (output.status.code(), stderr.lines().next()),
        (
            Some(2),
            Some("error: the following required arguments were not provided:")
        )
    );
}

#[test]
fn a_missing_language_server_is_an_explicit_error() {
    let dir = Path::new(env!("CARGO_TARGET_TMPDIR")).join("lsp-companion-missing");
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let alone: PathBuf = dir.join(vize().file_name().unwrap());
    // A hard link keeps the multi-hundred-MB debug executable off the disk twice.
    if std::fs::hard_link(vize(), &alone).is_err() {
        std::fs::copy(vize(), &alone).unwrap();
    }
    let expected = std::fs::canonicalize(&dir).unwrap().join(if cfg!(windows) {
        "vize-lsp.exe"
    } else {
        "vize-lsp"
    });

    for (command, args) in [("lsp", &["lsp"][..]), ("ide", &["ide", "--debug"][..])] {
        let output = run(&alone, args);
        assert_eq!(
            (
                output.status.code(),
                String::from_utf8(output.stderr).unwrap(),
                output.stdout
            ),
            (
                Some(1),
                format!(
                    "error: `vize {command}` runs in the companion executable `{}`, which is missing at {}.\nReinstall Vize so both executables are installed side by side.\n",
                    expected.file_name().unwrap().to_str().unwrap(),
                    expected.display()
                ),
                Vec::new()
            )
        );
    }
    std::fs::remove_dir_all(&dir).unwrap();
}
