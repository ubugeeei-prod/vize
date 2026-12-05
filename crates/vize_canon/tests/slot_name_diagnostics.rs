//! Native batch diagnostics must own the complete invalid static slot lookup.

use davinci_test_support::script_block_project as project;
use vize_l0::cstr;

#[test]
fn native_checker_reports_only_the_unknown_declared_static_slot() {
    let diagnostics = project::check(&[
        (
            "src/Unknown.vue",
            include_str!(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../tests/_fixtures/differential/typechecker/content-mapper-slot-name/src/Unknown.vue.txt"
            )),
        ),
        (
            "src/Valid.vue",
            include_str!(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../tests/_fixtures/differential/typechecker/content-mapper-slot-name/src/Valid.vue.txt"
            )),
        ),
        (
            "src/Dynamic.vue",
            include_str!(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../tests/_fixtures/differential/typechecker/content-mapper-slot-name/src/Dynamic.vue.txt"
            )),
        ),
        (
            "src/Untyped.vue",
            include_str!(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../tests/_fixtures/differential/typechecker/content-mapper-slot-name/src/Untyped.vue.txt"
            )),
        ),
        (
            "src/GenericConcrete.vue",
            include_str!(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../tests/_fixtures/differential/typechecker/content-mapper-slot-name/src/GenericConcrete.vue.txt"
            )),
        ),
        (
            "src/GenericPayload.vue",
            include_str!(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../tests/_fixtures/differential/typechecker/content-mapper-slot-name/src/GenericPayload.vue.txt"
            )),
        ),
        (
            "src/HelperBound.vue",
            include_str!(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../tests/_fixtures/differential/typechecker/content-mapper-slot-name/src/HelperBound.vue.txt"
            )),
        ),
        (
            "src/HelperFunction.vue",
            include_str!(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../tests/_fixtures/differential/typechecker/content-mapper-slot-name/src/HelperFunction.vue.txt"
            )),
        ),
        (
            "src/HelperName.vue",
            include_str!(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../tests/_fixtures/differential/typechecker/content-mapper-slot-name/src/HelperName.vue.txt"
            )),
        ),
        (
            "src/HelperPayload.vue",
            include_str!(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../tests/_fixtures/differential/typechecker/content-mapper-slot-name/src/HelperPayload.vue.txt"
            )),
        ),
        (
            "src/Mapped.vue",
            include_str!(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../tests/_fixtures/differential/typechecker/content-mapper-slot-name/src/Mapped.vue.txt"
            )),
        ),
        (
            "src/MappedBound.vue",
            include_str!(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../tests/_fixtures/differential/typechecker/content-mapper-slot-name/src/MappedBound.vue.txt"
            )),
        ),
        (
            "src/MappedUnknown.vue",
            include_str!(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../tests/_fixtures/differential/typechecker/content-mapper-slot-name/src/MappedUnknown.vue.txt"
            )),
        ),
        (
            "src/MappedShape.vue",
            include_str!(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../tests/_fixtures/differential/typechecker/content-mapper-slot-name/src/MappedShape.vue.txt"
            )),
        ),
        (
            "src/LiteralKeys.vue",
            include_str!(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../tests/_fixtures/differential/typechecker/content-mapper-slot-name/src/LiteralKeys.vue.txt"
            )),
        ),
        (
            "src/LiteralKeysInvalid.vue",
            include_str!(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../tests/_fixtures/differential/typechecker/content-mapper-slot-name/src/LiteralKeysInvalid.vue.txt"
            )),
        ),
        (
            "src/MappedDefault.vue",
            include_str!(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../tests/_fixtures/differential/typechecker/content-mapper-slot-name/src/MappedDefault.vue.txt"
            )),
        ),
        (
            "src/MappedOpen.vue",
            include_str!(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../tests/_fixtures/differential/typechecker/content-mapper-slot-name/src/MappedOpen.vue.txt"
            )),
        ),
        (
            "src/MappedOpenInvalid.vue",
            include_str!(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../tests/_fixtures/differential/typechecker/content-mapper-slot-name/src/MappedOpenInvalid.vue.txt"
            )),
        ),
        (
            "src/MappedInvalid.vue",
            include_str!(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../tests/_fixtures/differential/typechecker/content-mapper-slot-name/src/MappedInvalid.vue.txt"
            )),
        ),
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
            "src/HelperBound.vue(5,23) TS2345",
            "src/HelperName.vue(4,23) TS2345",
            "src/HelperPayload.vue(4,33) TS2322",
            "src/LiteralKeysInvalid.vue(4,23) TS2345",
            "src/MappedInvalid.vue(6,23) TS2345",
            "src/MappedOpenInvalid.vue(6,23) TS2345",
            "src/Unknown.vue(4,23) TS2345"
        ],
        "{diagnostics:#?}"
    );
}
