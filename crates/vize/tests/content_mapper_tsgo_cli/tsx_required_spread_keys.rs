//! TSX spreads and attributes into required SFC props. vue-tsc 3.3.13 rejects
//! an optional-keyed spread of a required prop, and so does vize now. Vue
//! camelizes kebab prop keys at runtime, so a kebab key is accepted and checked
//! as its camelized prop (vue-tsc rejects every kebab key). A component whose
//! props are an undiscriminated union accepts attributes from more than one
//! member, as vue-tsc does.

use std::path::PathBuf;

use super::{
    CompactString, TSGO_ENV, check_project, cstr, install_mapper_manifest, install_vue_package,
    options_array_native_root_13113::install_published_sdk, output_text, workspace_root,
};

macro_rules! reported {
    ($path:literal) => {
        include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/differential/typechecker/tsx-required-spread-keys/",
            $path
        ))
    };
}

const FILES: [(&str, &str); 5] = [
    ("tsconfig.json", reported!("tsconfig.json.txt")),
    ("src/KebabProps.vue", reported!("src/KebabProps.vue.txt")),
    (
        "src/RequiredProps.vue",
        reported!("src/RequiredProps.vue.txt"),
    ),
    ("src/UnionProps.vue", reported!("src/UnionProps.vue.txt")),
    ("src/use.tsx", reported!("src/use.tsx.txt")),
];

/// vue-tsc 3.3.13 reports these too, plus the two valid kebab keys at (15,29)
/// and (16,27).
const EXPECTED: [&str; 6] = [
    "src/use.tsx(13,32) TS2322",
    "src/use.tsx(14,32) TS2322",
    "src/use.tsx(17,25) TS2322",
    "src/use.tsx(19,28) TS2322",
    "src/use.tsx(20,34) TS2322",
    "src/use.tsx(21,31) TS2322",
];

/// Each diagnostic's head line as `file(line,col) code`.
fn located(stdout: &str) -> Vec<CompactString> {
    stdout
        .lines()
        .filter_map(|line| line.split_once(": error "))
        .map(|(at, rest)| cstr!("{at} {}", rest.split(':').next().unwrap_or(rest)))
        .collect()
}

#[test]
fn standard_tsgo_checks_required_props_through_spread_and_kebab_keys() {
    let Some(tsgo) = std::env::var_os(TSGO_ENV).map(PathBuf::from) else {
        eprintln!("skipping TSX required spread keys: {TSGO_ENV} is not set");
        return;
    };
    assert!(tsgo.is_file(), "{TSGO_ENV} is not a file");
    let cases_root = workspace_root().join("target/vize-tests/tests");
    std::fs::create_dir_all(&cases_root).unwrap();
    let receipt = tempfile::Builder::new()
        .prefix("content-mapper-tsx-required-spread-keys-")
        .tempdir_in(&cases_root)
        .unwrap();
    for published_sdk in [false, true] {
        let mode = if published_sdk { "sdk" } else { "embedded" };
        let project = receipt.path().join(mode);
        install_mapper_manifest(&project);
        install_vue_package(&project);
        if published_sdk {
            install_published_sdk(&project);
        }
        for (path, contents) in FILES {
            let path = project.join(path);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, contents).unwrap();
        }
        let output = check_project(&tsgo, &project, "tsconfig.json");
        assert_eq!(output.stderr, b"", "{mode}: {}", output_text(&output));
        let located = located(std::str::from_utf8(&output.stdout).unwrap());
        assert_eq!(
            located.iter().map(|at| at.as_str()).collect::<Vec<_>>(),
            EXPECTED,
            "{mode}: {}",
            output_text(&output)
        );
        assert_eq!(
            output.status.code(),
            Some(2),
            "{mode}: {}",
            output_text(&output)
        );
    }
}
