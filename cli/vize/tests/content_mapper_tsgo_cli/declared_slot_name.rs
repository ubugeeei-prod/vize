//! Typed static slot typos remain errors beside valid and inferred outlets.

use std::path::PathBuf;

use super::{TSGO_ENV, check_project, install_mapper_manifest, install_vue_package, output_text};
use vize_shared_lib::{String, cstr};

macro_rules! fixture {
    ($file:literal) => {
        include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/differential/typechecker/content-mapper-slot-name/",
            $file
        ))
    };
}

#[test]
fn standard_tsgo_reports_only_the_unknown_declared_static_slot() {
    let Some(tsgo) = std::env::var_os(TSGO_ENV).map(PathBuf::from) else {
        eprintln!("skipping slot name conformance: {TSGO_ENV} is not set");
        return;
    };
    assert!(tsgo.is_file(), "{TSGO_ENV} is not a file");
    let project = tempfile::tempdir().expect("temporary slot project");
    install_mapper_manifest(project.path());
    install_vue_package(project.path());
    std::fs::create_dir(project.path().join("src")).unwrap();
    let files = [
        ("src/BareJsSlots.vue", fixture!("src/BareJsSlots.vue.txt")),
        ("src/BareSlots.vue", fixture!("src/BareSlots.vue.txt")),
        (
            "src/BareUnboundSlots.vue",
            fixture!("src/BareUnboundSlots.vue.txt"),
        ),
        ("src/EmptySlots.vue", fixture!("src/EmptySlots.vue.txt")),
        (
            "src/DependentConditional.vue",
            fixture!("src/DependentConditional.vue.txt"),
        ),
        ("src/NumericIndex.vue", fixture!("src/NumericIndex.vue.txt")),
        ("src/StringIndex.vue", fixture!("src/StringIndex.vue.txt")),
        ("src/Dependent.vue", fixture!("src/Dependent.vue.txt")),
        (
            "src/DependentOpen.vue",
            fixture!("src/DependentOpen.vue.txt"),
        ),
        (
            "src/DependentTemplate.vue",
            fixture!("src/DependentTemplate.vue.txt"),
        ),
        (
            "src/ImplicitDefault.vue",
            fixture!("src/ImplicitDefault.vue.txt"),
        ),
        (
            "src/ImplicitDefaultPayload.vue",
            fixture!("src/ImplicitDefaultPayload.vue.txt"),
        ),
        (
            "src/ImplicitDefaultPayloadInvalid.vue",
            fixture!("src/ImplicitDefaultPayloadInvalid.vue.txt"),
        ),
        (
            "src/ImplicitHeaderOnly.vue",
            fixture!("src/ImplicitHeaderOnly.vue.txt"),
        ),
        (
            "src/ImplicitHeaderOnlyPayload.vue",
            fixture!("src/ImplicitHeaderOnlyPayload.vue.txt"),
        ),
        ("src/Numeric.vue", fixture!("src/Numeric.vue.txt")),
        ("tsconfig.json", fixture!("tsconfig.json.txt")),
        ("src/Unknown.vue", fixture!("src/Unknown.vue.txt")),
        ("src/Valid.vue", fixture!("src/Valid.vue.txt")),
        ("src/Dynamic.vue", fixture!("src/Dynamic.vue.txt")),
        ("src/Untyped.vue", fixture!("src/Untyped.vue.txt")),
        (
            "src/GenericConcrete.vue",
            fixture!("src/GenericConcrete.vue.txt"),
        ),
        (
            "src/GenericPayload.vue",
            fixture!("src/GenericPayload.vue.txt"),
        ),
        ("src/HelperBound.vue", fixture!("src/HelperBound.vue.txt")),
        (
            "src/HelperFunction.vue",
            fixture!("src/HelperFunction.vue.txt"),
        ),
        ("src/HelperName.vue", fixture!("src/HelperName.vue.txt")),
        (
            "src/HelperPayload.vue",
            fixture!("src/HelperPayload.vue.txt"),
        ),
        ("src/Mapped.vue", fixture!("src/Mapped.vue.txt")),
        ("src/MappedBound.vue", fixture!("src/MappedBound.vue.txt")),
        (
            "src/MappedUnknown.vue",
            fixture!("src/MappedUnknown.vue.txt"),
        ),
        ("src/MappedShape.vue", fixture!("src/MappedShape.vue.txt")),
        ("src/LiteralKeys.vue", fixture!("src/LiteralKeys.vue.txt")),
        (
            "src/LiteralKeysInvalid.vue",
            fixture!("src/LiteralKeysInvalid.vue.txt"),
        ),
        (
            "src/MappedDefault.vue",
            fixture!("src/MappedDefault.vue.txt"),
        ),
        ("src/MappedOpen.vue", fixture!("src/MappedOpen.vue.txt")),
        (
            "src/MappedOpenInvalid.vue",
            fixture!("src/MappedOpenInvalid.vue.txt"),
        ),
        (
            "src/MappedInvalid.vue",
            fixture!("src/MappedInvalid.vue.txt"),
        ),
    ];
    let mut config: serde_json::Value =
        serde_json::from_str(fixture!("tsconfig.json.txt")).unwrap();
    for newline in ["\n", "\r\n"] {
        for (file, source) in &files {
            std::fs::write(project.path().join(file), source.replace('\n', newline)).unwrap();
        }
        for no_implicit_any in [true, false] {
            config["compilerOptions"]["noImplicitAny"] = serde_json::json!(no_implicit_any);
            std::fs::write(
                project.path().join("tsconfig.json"),
                serde_json::to_vec(&config).unwrap(),
            )
            .unwrap();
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
                    "src/Dependent.vue(6,15) TS2339",
                    "src/DependentConditional.vue(7,15) TS2339",
                    "src/DependentOpen.vue(6,15) TS2339",
                    "src/DependentTemplate.vue(6,15) TS2339",
                    "src/EmptySlots.vue(5,4) TS2339",
                    "src/EmptySlots.vue(6,15) TS2339",
                    "src/GenericConcrete.vue(4,23) TS2339",
                    "src/HelperBound.vue(5,23) TS2339",
                    "src/HelperName.vue(4,23) TS2339",
                    "src/HelperPayload.vue(4,33) TS2322",
                    "src/ImplicitDefaultPayloadInvalid.vue(4,17) TS2322",
                    "src/ImplicitHeaderOnly.vue(4,12) TS2339",
                    "src/ImplicitHeaderOnlyPayload.vue(4,12) TS2339",
                    "src/LiteralKeysInvalid.vue(4,23) TS2339",
                    "src/MappedInvalid.vue(6,23) TS2339",
                    "src/MappedOpenInvalid.vue(6,23) TS2339",
                    "src/Numeric.vue(6,15) TS2339",
                    "src/Numeric.vue(7,18) TS2322",
                    "src/NumericIndex.vue(11,15) TS2339",
                    "src/NumericIndex.vue(12,15) TS2339",
                    "src/NumericIndex.vue(13,15) TS2339",
                    "src/NumericIndex.vue(14,15) TS2339",
                    "src/NumericIndex.vue(15,15) TS2339",
                    "src/NumericIndex.vue(16,18) TS2322",
                    "src/StringIndex.vue(13,18) TS2322",
                    "src/Unknown.vue(4,23) TS2339",
                ],
                "{}",
                output_text(&output)
            );
            assert_eq!(output.status.code(), Some(2), "{}", output_text(&output));
        }
    }
}
