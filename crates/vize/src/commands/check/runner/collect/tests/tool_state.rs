//! Tool state directories (`.vize/`, `.turbo/`) are never broad checker input.

use super::*;

#[test]
fn recursive_globs_skip_vize_and_turbo_state_directories() {
    let dir = tempfile::tempdir().unwrap();
    // Collected paths are canonical; macOS temp dirs sit behind a symlink.
    let root = &fs::canonicalize(dir.path()).unwrap();
    let source = write_file(root, "src/App.vue", "<template><div/></template>");
    write_file(root, ".vize/patina/session/App.vue", "invalid");
    write_file(root, "packages/app/.turbo/state/App.vue", "invalid");
    write_file(root, "packages/app/.turbo/state/probe.ts", "invalid");

    let files = collect_check_files(&[root.join("**/*.vue").display().to_string()], false);
    assert_eq!(files, vec![source]);
    let files = collect_check_files(&[root.join("**/*.ts").display().to_string()], false);
    assert!(files.is_empty(), "{files:?}");
}

#[test]
fn an_explicit_tool_state_root_is_still_collected() {
    let dir = tempfile::tempdir().unwrap();
    // Collected paths are canonical; macOS temp dirs sit behind a symlink.
    let root = &fs::canonicalize(dir.path()).unwrap();
    let state = write_file(root, ".turbo/state/App.vue", "<template><div/></template>");

    let files = collect_check_files(&[root.join(".turbo").display().to_string()], false);
    assert_eq!(files, vec![state]);
}
