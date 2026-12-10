//! TSX spreads and attributes into required SFC props. vue-tsc 3.3.14 rejects
//! an optional-keyed spread of a required prop, and so does vize. Vue camelizes
//! kebab prop keys at runtime, so a kebab key is accepted and checked as its
//! camelized prop (vue-tsc rejects every kebab key). A component whose props
//! are an undiscriminated union accepts attributes from more than one member,
//! each checked against the members declaring it, and rejects keys no member
//! declares. vue-tsc leaves a spread value unchecked when it belongs to another
//! member than the matching one; vize checks it as it checks the attribute.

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

const FILES: [(&str, &str); 13] = [
    ("tsconfig.json", reported!("tsconfig.json.txt")),
    ("tsconfig.exact.json", reported!("tsconfig.exact.json.txt")),
    ("src/BigintProps.vue", reported!("src/BigintProps.vue.txt")),
    (
        "src/ClassNumberProps.vue",
        reported!("src/ClassNumberProps.vue.txt"),
    ),
    ("src/ClassProps.vue", reported!("src/ClassProps.vue.txt")),
    ("src/KebabProps.vue", reported!("src/KebabProps.vue.txt")),
    ("src/KindProps.vue", reported!("src/KindProps.vue.txt")),
    (
        "src/RequiredProps.vue",
        reported!("src/RequiredProps.vue.txt"),
    ),
    ("src/SizeProps.vue", reported!("src/SizeProps.vue.txt")),
    ("src/SymbolProps.vue", reported!("src/SymbolProps.vue.txt")),
    ("src/UnionProps.vue", reported!("src/UnionProps.vue.txt")),
    ("src/keys.ts", reported!("src/keys.ts.txt")),
    ("src/use.tsx", reported!("src/use.tsx.txt")),
];

/// vue-tsc 3.3.14 also reports the valid kebab keys at (18,29) and (19,27) and
/// accepts the wrong spread values at (27,29) and (33,34). It points the other
/// three union errors at (26,28), (35,52) and (36,48).
const EXPECTED: [&str; 14] = [
    "src/use.tsx(16,32) TS2322",
    "src/use.tsx(17,32) TS2322",
    "src/use.tsx(20,25) TS2322",
    "src/use.tsx(22,28) TS2322",
    "src/use.tsx(23,34) TS2322",
    "src/use.tsx(24,31) TS2322",
    "src/use.tsx(25,45) TS2322",
    "src/use.tsx(26,39) TS2322",
    "src/use.tsx(27,29) TS2322",
    "src/use.tsx(28,48) TS2322",
    "src/use.tsx(33,34) TS2322",
    "src/use.tsx(35,27) TS2322",
    "src/use.tsx(36,29) TS2322",
    "src/use.tsx(38,53) TS2322",
];

/// Unique-symbol and bigint discriminants keep the per-member check, and an
/// undeclared key stays an error with an `undefined` value. vue-tsc reports
/// these rows at a later column. A `class` prop declared by one member keeps
/// its type there, at the same position as vue-tsc.
const TAIL: [&str; 5] = [
    "src/use.tsx(48,29) TS2322",
    "src/use.tsx(50,29) TS2322",
    "src/use.tsx(51,55) TS2322",
    "src/use.tsx(52,53) TS2322",
    "src/use.tsx(55,28) TS2322",
];

/// The optional camel spread over a definite kebab key, then the optional camel
/// and kebab spread. At (42,35) the kebab key meets the required prop, but
/// without `exactOptionalPropertyTypes` the optional camel key may still set it
/// to `undefined`, so its value is rejected, as vue-tsc rejects it. With the
/// option the camel key is absent or a number, so the element is valid. The
/// missing prop at (43,35) is reported under either config, with its code.
const CONFIGS: [(&str, &[&str]); 2] = [
    (
        "tsconfig.json",
        &["src/use.tsx(42,35) TS2322", "src/use.tsx(43,35) TS2322"],
    ),
    ("tsconfig.exact.json", &["src/use.tsx(43,35) TS2375"]),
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
        for (config, spreads) in CONFIGS {
            let output = check_project(&tsgo, &project, config);
            assert_eq!(
                output.stderr,
                b"",
                "{mode} {config}: {}",
                output_text(&output)
            );
            let located = located(std::str::from_utf8(&output.stdout).unwrap());
            assert_eq!(
                located.iter().map(|at| at.as_str()).collect::<Vec<_>>(),
                EXPECTED
                    .into_iter()
                    .chain(spreads.iter().copied())
                    .chain(TAIL)
                    .collect::<Vec<_>>(),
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
