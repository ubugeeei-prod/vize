//! #12458: a fallthrough attribute value error reaches the Content Mapper host
//! with the code, message and span `vize check` reports.

use std::{fs, path::PathBuf, process::Command};

use super::{
    TSGO_ENV, check_project, install_mapper_manifest, install_vue_package, output_text,
    workspace_root,
};
use vize_shared_lib::{String as CompactString, cstr};

macro_rules! fixture {
    ($path:literal) => {
        include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/differential/typechecker/fallthrough-value-12458/",
            $path
        ))
    };
}

macro_rules! issue_12491_fixture {
    ($path:literal) => {
        include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/differential/typechecker/relaxed-fallthrough-undefined-12491/",
            $path
        ))
    };
}

/// One owner each: the original fallthrough value, a declared prop, a
/// literal fallthrough value and an ARIA attr.
const EXPECTED: [(&str, u32, u32, &str); 4] = [
    (
        "App.vue",
        5,
        21,
        "Type '{}' is not assignable to type 'Numberish | undefined'.",
    ),
    (
        "App.vue",
        6,
        11,
        "Type 'number' is not assignable to type 'string'.",
    ),
    (
        "App.vue",
        6,
        22,
        "Type 'true' is not assignable to type 'Numberish | undefined'.",
    ),
    (
        "App.vue",
        6,
        39,
        "Type '1' is not assignable to type 'Booleanish | undefined'.",
    ),
];

#[test]
fn standard_tsgo_reports_fallthrough_values_like_vize_check() {
    check_pair(
        "fallthrough-value-12458-",
        fixture!("tsconfig.json.txt"),
        &[
            ("Field.vue", fixture!("Field.vue.txt")),
            ("App.vue", fixture!("App.vue.txt")),
        ],
        &EXPECTED,
    );
}

/// A fallthrough root's `Partial` literal and the per-prop assignment render
/// the same wrong-value message; the host must still see it once.
#[test]
fn relaxed_fallthrough_roots_report_wrong_values_once() {
    check_pair(
        "fallthrough-relaxed-root-12458-",
        fixture!("relaxed/tsconfig.json.txt"),
        &[
            ("Inner.vue", fixture!("relaxed/Inner.vue.txt")),
            ("Typed.vue", fixture!("relaxed/Typed.vue.txt")),
        ],
        &[(
            "Typed.vue",
            5,
            11,
            "Type 'number' is not assignable to type 'string'.",
        )],
    );
}

#[test]
fn relaxed_fallthrough_roots_report_undefined_required_props() {
    check_pair(
        "fallthrough-relaxed-undefined-12458-",
        issue_12491_fixture!("tsconfig.json.txt"),
        &[
            ("Inner.vue", issue_12491_fixture!("Inner.vue.txt")),
            ("Wrapper.vue", issue_12491_fixture!("Wrapper.vue.txt")),
        ],
        &[(
            "Wrapper.vue",
            5,
            11,
            "Type 'undefined' is not assignable to type 'string'.",
        )],
    );
}

/// A generic child infers its props from the literal, and its per-prop
/// contracts are `unknown` or `any`: the literal stays the only owner.
#[test]
fn generic_children_keep_the_literal_as_owner() {
    check_pair(
        "fallthrough-generic-12458-",
        fixture!("generic/tsconfig.json.txt"),
        &[
            ("Generic.vue", fixture!("generic/Generic.vue.txt")),
            ("GenericLib.ts", fixture!("generic/GenericLib.ts.txt")),
            ("App.vue", fixture!("generic/App.vue.txt")),
        ],
        &[
            (
                "App.vue",
                6,
                29,
                "Type 'string' is not assignable to type 'number'.",
            ),
            (
                "App.vue",
                7,
                32,
                "Type 'string' is not assignable to type 'number'.",
            ),
        ],
    );
}

/// The exact TS2322 vector through tsc and the Vize mapper, and through
/// `vize check` whenever a Corsa executable resolves.
fn check_pair(
    prefix: &str,
    config: &str,
    files: &[(&str, &str)],
    expected: &[(&str, u32, u32, &str)],
) {
    let Some(tsgo) = std::env::var_os(TSGO_ENV).map(PathBuf::from) else {
        eprintln!("skipping exact Content Mapper conformance: {TSGO_ENV} is not set");
        return;
    };
    assert!(tsgo.is_file(), "{TSGO_ENV} is not a file");
    let cases_root = workspace_root().join("target/vize-tests/tests");
    fs::create_dir_all(&cases_root).unwrap();
    let project = tempfile::Builder::new()
        .prefix(prefix)
        .tempdir_in(cases_root)
        .unwrap();
    install_mapper_manifest(project.path());
    install_vue_package(project.path());
    fs::create_dir(project.path().join("src")).unwrap();
    fs::write(project.path().join("tsconfig.json"), config).unwrap();
    for (name, source) in files {
        fs::write(project.path().join("src").join(name), source).unwrap();
    }

    let output = check_project(&tsgo, project.path(), "tsconfig.json");
    let stdout = std::str::from_utf8(&output.stdout).unwrap();
    let mut mapped = stdout
        .lines()
        .filter(|line| line.contains(": error TS"))
        .collect::<Vec<_>>();
    mapped.sort_unstable();
    let mut wanted = expected
        .iter()
        .map(|(file, line, column, message)| {
            cstr!("src/{file}({line},{column}): error TS2322: {message}")
        })
        .collect::<Vec<_>>();
    wanted.sort_unstable();
    assert_eq!(mapped, wanted, "{}", output_text(&output));

    let Some(corsa) = crate::support::corsa_path::resolve(workspace_root()) else {
        eprintln!("skipping the vize check side: no Corsa executable resolved");
        return;
    };
    let batch = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(project.path())
        .env("CORSA_PATH", corsa)
        .args([
            "check",
            "--tsconfig",
            "tsconfig.json",
            "src",
            "--format",
            "json",
        ])
        .output()
        .unwrap();
    let report: serde_json::Value = serde_json::from_slice(&batch.stdout)
        .unwrap_or_else(|error| panic!("{error}\n{}", output_text(&batch)));
    let mut checked = report["files"]
        .as_array()
        .unwrap()
        .iter()
        .flat_map(|file| {
            let path = file["file"].as_str().unwrap();
            file["diagnostics"]
                .as_array()
                .unwrap()
                .iter()
                .map(move |diagnostic| {
                    let text = diagnostic.as_str().unwrap();
                    let head = text.split_once(" (source: ").map_or(text, |(head, _)| head);
                    cstr!("{path} {head}")
                })
        })
        .collect::<Vec<CompactString>>();
    checked.sort_unstable();
    let mut wanted = expected
        .iter()
        .map(|(file, line, column, message)| {
            cstr!("src/{file} error:{line}:{column} [TS2322] {message}")
        })
        .collect::<Vec<_>>();
    wanted.sort_unstable();
    assert_eq!(checked, wanted, "{}", output_text(&batch));
}
