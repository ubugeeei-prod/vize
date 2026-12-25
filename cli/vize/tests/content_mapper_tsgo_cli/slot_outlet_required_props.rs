//! A slot payload's missing members belong to the authored outlet tag.

use std::path::PathBuf;

use super::{TSGO_ENV, check_project, install_mapper_manifest, install_vue_package, output_text};
use vize_shared_lib::{String, cstr};

macro_rules! fixture {
    ($file:literal) => {
        include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/../../tests/_fixtures/differential/typechecker/content-mapper-slot-outlet-required-props/", $file))
    };
}

#[test]
fn standard_tsgo_reports_missing_required_slot_payload_members() {
    let Some(tsgo) = std::env::var_os(TSGO_ENV).map(PathBuf::from) else {
        eprintln!("skipping slot payload conformance: {TSGO_ENV} is not set");
        return;
    };
    assert!(tsgo.is_file(), "{TSGO_ENV} is not a file");
    let project = tempfile::tempdir().expect("temporary slot project");
    install_mapper_manifest(project.path());
    install_vue_package(project.path());
    std::fs::create_dir(project.path().join("src")).unwrap();
    for (file, source) in [
        ("tsconfig.json", fixture!("tsconfig.json.txt")),
        ("src/Missing.vue", fixture!("src/Missing.vue.txt")),
        ("src/Spread.vue", fixture!("src/Spread.vue.txt")),
        ("src/Valid.vue", fixture!("src/Valid.vue.txt")),
    ] {
        std::fs::write(project.path().join(file), source).unwrap();
    }
    let output = check_project(&tsgo, project.path(), "tsconfig.json");
    assert_eq!(output.stderr, b"", "{}", output_text(&output));
    let mut diagnostics: Vec<String> = std::str::from_utf8(&output.stdout)
        .unwrap()
        .lines()
        .filter_map(|line| line.split_once(": error "))
        .map(|(at, rest)| cstr!("{at} {}", rest.split(':').next().unwrap_or(rest)))
        .collect();
    diagnostics.sort();
    assert_eq!(
        diagnostics,
        [
            "src/Missing.vue(5,12) TS2741",
            "src/Spread.vue(5,12) TS2741",
        ],
        "{}",
        output_text(&output)
    );
    assert_eq!(output.status.code(), Some(2), "{}", output_text(&output));
}
