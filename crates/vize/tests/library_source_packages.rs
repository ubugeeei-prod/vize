//! Source distributions follow the current opinionated lint preset, including examples.
use std::path::Path;
use std::process::Command;

#[test]
fn source_library_sfcs_follow_opinionated_conventions() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(root)
        .args([
            "lint",
            "--preset",
            "opinionated",
            "--max-warnings",
            "0",
            "npm/lib",
        ])
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "{}\n{}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    );
}
