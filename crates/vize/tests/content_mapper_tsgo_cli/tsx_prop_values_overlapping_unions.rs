//! TSX attribute values against required SFC props, and union props whose
//! discriminant values overlap, as vue-tsc 3.3.14 checks them. An explicit
//! `undefined` (or a value that may be `undefined`) is rejected for a required
//! prop whose type excludes it, in both `exactOptionalPropertyTypes` modes. A
//! union discriminated by `kind` admits the keys of every member the element's
//! own `kind` value matches, as TypeScript narrows an object literal: `'x'`
//! matches both `{ kind: 'x' }` and `{ kind: string }`, so `b` is known there.

use std::path::PathBuf;

use super::{
    CompactString, TSGO_ENV, check_project, cstr, install_mapper_manifest, install_vue_package,
    options_array_native_root_13113::install_published_sdk, output_text, workspace_root,
};

macro_rules! reported {
    ($path:literal) => {
        include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/differential/typechecker/tsx-prop-values-overlapping-unions/",
            $path
        ))
    };
}

const FILES: [(&str, &str); 7] = [
    ("tsconfig.json", reported!("tsconfig.json.txt")),
    ("tsconfig.exact.json", reported!("tsconfig.exact.json.txt")),
    ("src/Count.vue", reported!("src/Count.vue.txt")),
    ("src/Kind.vue", reported!("src/Kind.vue.txt")),
    ("src/Tag.vue", reported!("src/Tag.vue.txt")),
    ("src/Tri.vue", reported!("src/Tri.vue.txt")),
    ("src/use.tsx", reported!("src/use.tsx.txt")),
];

/// Explicit or possible `undefined` for a required prop, then the controls: a
/// declared `number | undefined` prop and an optional prop accept `undefined`
/// (16 is the exact-mode row below), a missing prop, a wrong value and an
/// unknown key are errors. vue-tsc reports the same rows at the same columns.
const VALUES: [&str; 8] = [
    "src/use.tsx(10,31) TS2322",
    "src/use.tsx(11,30) TS2322",
    "src/use.tsx(12,32) TS2322",
    "src/use.tsx(13,24) TS2322",
    "src/use.tsx(14,32) TS2322",
    "src/use.tsx(17,25) TS2322",
    "src/use.tsx(18,29) TS2322",
    "src/use.tsx(19,54) TS2322",
];

/// Overlapping discriminants accept rows 22, 24, 25, 29, 30 and 31, as vue-tsc
/// does. A key no matching member declares, a wrong value for a key the
/// matching members declare, and the strictly discriminated union stay errors.
/// vue-tsc reports rows 26, 33 and 34 at the offending key, (26,40), (33,41)
/// and (34,44).
const UNIONS: [&str; 6] = [
    "src/use.tsx(26,27) TS2322",
    "src/use.tsx(27,49) TS2322",
    "src/use.tsx(28,57) TS2322",
    "src/use.tsx(32,28) TS2322",
    "src/use.tsx(33,28) TS2322",
    "src/use.tsx(34,24) TS2322",
];

/// `label={undefined}` on an optional prop is an error only without
/// `undefined` in its type under `exactOptionalPropertyTypes`.
const CONFIGS: [(&str, Option<&str>); 2] = [
    ("tsconfig.json", None),
    ("tsconfig.exact.json", Some("src/use.tsx(16,31) TS2375")),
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
fn standard_tsgo_checks_prop_values_and_overlapping_union_discriminants() {
    let Some(tsgo) = std::env::var_os(TSGO_ENV).map(PathBuf::from) else {
        eprintln!("skipping TSX prop values and overlapping unions: {TSGO_ENV} is not set");
        return;
    };
    assert!(tsgo.is_file(), "{TSGO_ENV} is not a file");
    let cases_root = workspace_root().join("target/vize-tests/tests");
    std::fs::create_dir_all(&cases_root).unwrap();
    let receipt = tempfile::Builder::new()
        .prefix("content-mapper-tsx-prop-values-")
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
        for (config, exact) in CONFIGS {
            let output = check_project(&tsgo, &project, config);
            assert_eq!(
                output.stderr,
                b"",
                "{mode} {config}: {}",
                output_text(&output)
            );
            let mut expected = VALUES.to_vec();
            expected.extend(exact);
            expected.sort_by_key(|at| row(at));
            expected.extend(UNIONS);
            let located = located(std::str::from_utf8(&output.stdout).unwrap());
            assert_eq!(
                located.iter().map(|at| at.as_str()).collect::<Vec<_>>(),
                expected,
                "{mode} {config}: {}",
                output_text(&output)
            );
            assert_eq!(
                output.status.code(),
                Some(2),
                "{mode} {config}: {}",
                output_text(&output)
            );
        }
    }
}

/// The line number of a `file(line,col) code` entry.
fn row(at: &str) -> u32 {
    at.split_once('(')
        .and_then(|(_, rest)| rest.split_once(','))
        .and_then(|(line, _)| line.parse().ok())
        .unwrap()
}
