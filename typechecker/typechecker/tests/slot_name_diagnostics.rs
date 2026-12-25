//! Native batch diagnostics must own the complete invalid static slot lookup.

use davinci_test_support::script_block_project as project;
use vize_shared_lib::cstr;

#[test]
fn native_checker_reports_only_the_unknown_declared_static_slot() {
    let fixtures = [
        (
            "src/BareJsSlots.vue",
            include_str!(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../tests/_fixtures/differential/typechecker/content-mapper-slot-name/src/BareJsSlots.vue.txt"
            )),
        ),
        (
            "src/BareSlots.vue",
            include_str!(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../tests/_fixtures/differential/typechecker/content-mapper-slot-name/src/BareSlots.vue.txt"
            )),
        ),
        (
            "src/BareUnboundSlots.vue",
            include_str!(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../tests/_fixtures/differential/typechecker/content-mapper-slot-name/src/BareUnboundSlots.vue.txt"
            )),
        ),
        (
            "src/EmptySlots.vue",
            include_str!(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../tests/_fixtures/differential/typechecker/content-mapper-slot-name/src/EmptySlots.vue.txt"
            )),
        ),
        (
            "src/DependentConditional.vue",
            include_str!(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../tests/_fixtures/differential/typechecker/content-mapper-slot-name/src/DependentConditional.vue.txt"
            )),
        ),
        (
            "src/NumericIndex.vue",
            include_str!(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../tests/_fixtures/differential/typechecker/content-mapper-slot-name/src/NumericIndex.vue.txt"
            )),
        ),
        (
            "src/StringIndex.vue",
            include_str!(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../tests/_fixtures/differential/typechecker/content-mapper-slot-name/src/StringIndex.vue.txt"
            )),
        ),
        (
            "src/Dependent.vue",
            include_str!(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../tests/_fixtures/differential/typechecker/content-mapper-slot-name/src/Dependent.vue.txt"
            )),
        ),
        (
            "src/DependentOpen.vue",
            include_str!(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../tests/_fixtures/differential/typechecker/content-mapper-slot-name/src/DependentOpen.vue.txt"
            )),
        ),
        (
            "src/DependentTemplate.vue",
            include_str!(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../tests/_fixtures/differential/typechecker/content-mapper-slot-name/src/DependentTemplate.vue.txt"
            )),
        ),
        (
            "src/ImplicitDefault.vue",
            include_str!(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../tests/_fixtures/differential/typechecker/content-mapper-slot-name/src/ImplicitDefault.vue.txt"
            )),
        ),
        (
            "src/ImplicitDefaultPayload.vue",
            include_str!(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../tests/_fixtures/differential/typechecker/content-mapper-slot-name/src/ImplicitDefaultPayload.vue.txt"
            )),
        ),
        (
            "src/ImplicitDefaultPayloadInvalid.vue",
            include_str!(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../tests/_fixtures/differential/typechecker/content-mapper-slot-name/src/ImplicitDefaultPayloadInvalid.vue.txt"
            )),
        ),
        (
            "src/ImplicitHeaderOnly.vue",
            include_str!(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../tests/_fixtures/differential/typechecker/content-mapper-slot-name/src/ImplicitHeaderOnly.vue.txt"
            )),
        ),
        (
            "src/ImplicitHeaderOnlyPayload.vue",
            include_str!(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../tests/_fixtures/differential/typechecker/content-mapper-slot-name/src/ImplicitHeaderOnlyPayload.vue.txt"
            )),
        ),
        (
            "src/Numeric.vue",
            include_str!(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../tests/_fixtures/differential/typechecker/content-mapper-slot-name/src/Numeric.vue.txt"
            )),
        ),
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
    ];
    for newline in ["\n", "\r\n"] {
        let normalized: Vec<_> = fixtures
            .iter()
            .map(|(file, source)| (*file, source.replace('\n', newline)))
            .collect();
        let sources: Vec<_> = normalized
            .iter()
            .map(|(file, source)| (*file, source.as_str()))
            .collect();
        let diagnostics = project::check(&sources);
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
            "{diagnostics:#?}"
        );
    }
}
