//! Native batch diagnostics must own the complete invalid static slot lookup.

use davinci_test_support::script_block_project as project;
use vize_l0::cstr;

macro_rules! fixture {
    ($file:literal) => {
        include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/differential/typechecker/content-mapper-slot-name/src/",
            $file
        ))
    };
}

#[test]
fn native_checker_reports_only_the_unknown_declared_static_slot() {
    let diagnostics = project::check(&[
        ("src/Unknown.vue", fixture!("Unknown.vue.txt")),
        ("src/Valid.vue", fixture!("Valid.vue.txt")),
        ("src/Dynamic.vue", fixture!("Dynamic.vue.txt")),
        ("src/Untyped.vue", fixture!("Untyped.vue.txt")),
        (
            "src/GenericConcrete.vue",
            fixture!("GenericConcrete.vue.txt"),
        ),
        ("src/GenericPayload.vue", fixture!("GenericPayload.vue.txt")),
        ("src/Mapped.vue", fixture!("Mapped.vue.txt")),
        ("src/MappedBound.vue", fixture!("MappedBound.vue.txt")),
        ("src/MappedUnknown.vue", fixture!("MappedUnknown.vue.txt")),
        ("src/MappedShape.vue", fixture!("MappedShape.vue.txt")),
        ("src/LiteralKeys.vue", fixture!("LiteralKeys.vue.txt")),
        (
            "src/LiteralKeysInvalid.vue",
            fixture!("LiteralKeysInvalid.vue.txt"),
        ),
        ("src/MappedDefault.vue", fixture!("MappedDefault.vue.txt")),
        ("src/MappedOpen.vue", fixture!("MappedOpen.vue.txt")),
        (
            "src/MappedOpenInvalid.vue",
            fixture!("MappedOpenInvalid.vue.txt"),
        ),
        ("src/MappedInvalid.vue", fixture!("MappedInvalid.vue.txt")),
    ]);
    let locations: Vec<_> = diagnostics
        .iter()
        .map(|diagnostic| {
            let (at, rest) = diagnostic.split_once(": error ").expect("error diagnostic");
            cstr!("{at} {}", rest.split(':').next().expect("diagnostic code"))
        })
        .collect();
    assert_eq!(
        locations,
        [
            "src/GenericConcrete.vue(4,23) TS2345",
            "src/LiteralKeysInvalid.vue(4,23) TS2345",
            "src/MappedInvalid.vue(6,23) TS2345",
            "src/MappedOpenInvalid.vue(6,23) TS2345",
            "src/Unknown.vue(4,23) TS2345"
        ],
        "{diagnostics:#?}"
    );
}
