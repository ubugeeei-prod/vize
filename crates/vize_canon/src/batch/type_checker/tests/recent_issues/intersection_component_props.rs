//! #13689 uses real Vue and SFC intersections in both orders, without Nuxt.
use super::super::resolve_test_tsgo_binary;
use super::real_vue::create_project_case;
use crate::batch::{BatchTypeChecker, TypeChecker};

#[test]
fn intersection_props_match_the_vue_tsc_negative_controls() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let fixture = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../tests/_fixtures/differential/typechecker/component-intersection-props-13689");
    let names = [
        "Authored.vue",
        "OpaqueAuthored.vue",
        "OpaqueAuthoredSecond.vue",
        "OpaqueStaticNever.vue",
        "OpaqueStaticOpen.vue",
        "OpaqueStaticPattern.vue",
        "OpaqueStaticLiteral.vue",
        "Exposed.vue",
        "ExposedAny.vue",
        "ExposedUnknown.vue",
        "ExposedNever.vue",
        "ExposedConflictingProps.vue",
        "ExposedConflictingEmit.vue",
        "ExposedConflictingSlots.vue",
        "RawMethods.vue",
        "RawComputed.vue",
        "RawSetup.vue",
        "ExposedAlias.vue",
        "ExposedUnion.vue",
        "ExposedOpen.vue",
        "ExposedPattern.vue",
        "ExposedNoRawUnion.vue",
        "OptionalSource.vue",
        "StaticNever.vue",
        "StaticOpen.vue",
        "StaticLiteral.vue",
        "StaticPattern.vue",
        "OwnLiteral.vue",
        "OwnPattern.vue",
        "OwnIndex.vue",
        "Child.vue",
        "Empty.vue",
        "Emit.vue",
        "Fresh.vue",
        "Second.vue",
        "Generic.vue",
        "lazy.ts",
        "Valid.vue",
        "Invalid.vue",
        "controls.ts",
        "tsconfig.json",
    ];
    let sources: Vec<_> = names
        .iter()
        .map(|name| std::fs::read_to_string(fixture.join(format!("{name}.txt"))).unwrap())
        .collect();
    let files: Vec<_> = names
        .iter()
        .zip(&sources)
        .map(|(name, source)| (*name, source.as_str()))
        .collect();
    let root = create_project_case("component-intersection-props-13689", &files);
    let mut checker = BatchTypeChecker::new(&root).unwrap();
    checker.scan_project().unwrap();
    let result = checker.check_project().unwrap();
    let mut complete: Vec<_> = result
        .diagnostics
        .iter()
        .map(|diagnostic| {
            serde_json::json!({
                "file": diagnostic.file.strip_prefix(&root).unwrap(),
                "line": diagnostic.line + 1,
                "column": diagnostic.column + 1,
                "code": diagnostic.code,
                "severity": diagnostic.severity,
                "message": diagnostic.message,
                "blockType": diagnostic.block_type.map(|block| block.block_name()),
            })
        })
        .collect();
    // Captured from the actual source producer on #13912/c83d20f8a3,
    // Actions 46144248346, retaining every public Diagnostic field.
    let mut expected: Vec<serde_json::Value> =
        serde_json::from_str(include_str!("intersection_component_props.native.json")).unwrap();
    complete.sort_by_cached_key(serde_json::Value::to_string);
    expected.sort_by_cached_key(serde_json::Value::to_string);
    assert_eq!(complete, expected, "complete native diagnostic multiset");
    let mut actual: Vec<_> = result
        .diagnostics
        .iter()
        .map(|diagnostic| {
            assert_eq!(
                diagnostic.file,
                root.join("Invalid.vue"),
                "{:#?}",
                result.diagnostics
            );
            (diagnostic.line + 1, diagnostic.column + 1, diagnostic.code)
        })
        .collect();
    actual.sort();
    std::fs::remove_dir_all(&root).unwrap();
    // With exact optional props the native checker renders three bindings at
    // both projections: the annotation retains the literal and `undefined`,
    // while the whole-props literal widens the value and checks presence.
    // The same twins exist for an ordinary optional prop with the preceding
    // producer. Keep the complete native packet before comparing authored
    // findings with the unchanged Vue-TSC oracle below.
    actual.dedup();
    assert_eq!(
        actual,
        [
            (6, 4, Some(2345)),
            (7, 11, Some(2322)),
            (8, 24, Some(2322)),
            (9, 24, Some(2353)),
            (10, 4, Some(2345)),
            (11, 33, Some(2322)),
            (12, 24, Some(2353)),
            (13, 25, Some(2322)),
            (14, 15, Some(2322)),
            (15, 15, Some(2353)),
        ],
        "{:#?}",
        result.diagnostics
    );
}

#[test]
fn component_identity_keeps_global_instance_raw_metadata() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let fixture = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../tests/_fixtures/differential/typechecker/component-intersection-props-13689");
    let globals = fixture.join("globals");
    let component = std::fs::read_to_string(globals.join("Augmented.vue.txt")).unwrap();
    let common = std::fs::read_to_string(globals.join("controls.ts.txt")).unwrap();
    let config = std::fs::read_to_string(fixture.join("tsconfig.json.txt")).unwrap();
    for kind in ["object", "any", "unknown", "never"] {
        let augmentation =
            std::fs::read_to_string(globals.join(format!("{kind}.d.ts.txt"))).unwrap();
        let mut controls = common.clone();
        if kind == "object" {
            controls.push_str(
                &std::fs::read_to_string(globals.join("object-controls.ts.txt")).unwrap(),
            );
        }
        let root = create_project_case(
            &format!("component-instance-raw-metadata-{kind}"),
            &[
                ("Augmented.vue", component.as_str()),
                ("globals.d.ts", augmentation.as_str()),
                ("controls.ts", controls.as_str()),
                ("tsconfig.json", config.as_str()),
            ],
        );
        let mut checker = BatchTypeChecker::new(&root).unwrap();
        checker.scan_project().unwrap();
        let result = checker.check_project().unwrap();
        std::fs::remove_dir_all(&root).unwrap();
        assert!(
            result.diagnostics.is_empty(),
            "{kind}: {:#?}",
            result.diagnostics
        );
    }
}

#[test]
fn private_intersection_helper_names_preserve_the_complete_authored_diagnostic() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let fixture = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../tests/_fixtures/differential/typechecker/component-intersection-props-13689");
    let names = [
        "Child.vue",
        "HelperAliases.vue",
        "HelperNamespaces.vue",
        "HelperNamespaceImports.vue",
        "HelperTypeImports.vue",
        "HelperValueImports.vue",
        "HelperGeneric.vue",
        "HelperGlobalAliases.vue",
        "HelperPlain.vue",
        "HelperWrongValue.vue",
        "helper-authored.ts",
        "helper-globals.d.ts",
        "tsconfig.json",
    ];
    let sources: Vec<_> = names
        .iter()
        .map(|name| std::fs::read_to_string(fixture.join(format!("{name}.txt"))).unwrap())
        .collect();
    let files: Vec<_> = names
        .iter()
        .zip(&sources)
        .map(|(name, source)| (*name, source.as_str()))
        .collect();
    let root = create_project_case("private-intersection-helper-hygiene-13689", &files);
    let mut checker = BatchTypeChecker::new(&root).unwrap();
    checker.scan_project().unwrap();
    let result = checker.check_project().unwrap();
    let complete: Vec<_> = result
        .diagnostics
        .iter()
        .map(|diagnostic| {
            serde_json::json!({
                "file": diagnostic.file.strip_prefix(&root).unwrap(),
                "line": diagnostic.line + 1,
                "column": diagnostic.column + 1,
                "code": diagnostic.code,
                "severity": diagnostic.severity,
                "message": diagnostic.message,
                "blockType": diagnostic.block_type.map(|block| block.block_name()),
            })
        })
        .collect();
    std::fs::remove_dir_all(&root).unwrap();
    // The preserved65a CLI independently reports this sole authored error at
    // 7:11. Its renderer does not expose block_type; this API assertion also
    // fixes that public field instead of pretending the CLI captured it.
    assert_eq!(
        complete,
        [serde_json::json!({
            "file": "HelperWrongValue.vue",
            "line": 7,
            "column": 11,
            "code": 2322,
            "severity": 1,
            "message": "Type 'number' is not assignable to type 'string'.",
            "blockType": "template",
        })],
        "complete helper-hygiene diagnostic packet",
    );
}
