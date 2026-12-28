//! Custom directive values are checked against `Directive<El, Value>` (#3445).
//!
//! A custom directive's bound value used to reach vize's undefined-identifier
//! detector and nothing else, so `v-focus="'nope'"` against a
//! `Directive<HTMLElement, number>` was silent where `vue-tsc` reports
//! `TS2322`. Both oracles below are vue-tsc 3.3.4 on byte-identical workspaces.

use super::super::{create_project_case, resolve_test_tsgo_binary, snapshot_project_diagnostics};
use vize_shared_lib::{String, cstr};

/// vue-tsc 3.3.4:
///
/// ```text
/// src/App.vue(7,17): error TS2322: Type 'string' is not assignable to type 'number'.
/// ```
///
/// Column 17 is the start of the authored value `'nope'` — not the directive
/// name, which is where the native prop check anchors. The correct second usage
/// (`v-focus="1"`) is quiet in both tools and must stay that way.
#[test]
fn custom_directive_value_is_checked_against_its_declared_value_type() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let project_root = create_project_case(
        "custom-directive-value-check",
        &[(
            "src/App.vue",
            r#"<script setup lang="ts">
import type { Directive } from 'vue'
const vFocus: Directive<HTMLElement, number> = () => {}
</script>

<template>
  <div v-focus="'nope'" />
  <div v-focus="1" />
</template>
"#,
        )],
    );

    let snapshot = snapshot_project_diagnostics(&project_root);
    let _ = std::fs::remove_dir_all(&project_root);
    let Some(snapshot) = snapshot else {
        return;
    };

    assert_eq!(
        snapshot,
        vec![(
            String::from("src/App.vue"),
            Some(2322),
            String::from("7:17:error Type 'string' is not assignable to type 'number'."),
        )]
    );
}

/// vue-tsc 3.3.11 reports only the two unknown `v-global` names under
/// strictTemplates. With checkUnknownDirectives off it reports nothing.
/// In both modes, no value check is possible for these directives:
///
/// * `vUntyped: Directive` leaves `Value` at its `any` default, so nothing about
///   the bound value is knowable.
/// * `vNotADirective = 42` does not match `Directive<any, infer V>` at all and
///   resolves to `unknown`, which accepts any value.
/// * An argument and modifiers on any of them (`v-access:code="[…]"`, the
///   vue-vben-admin shape) are as unknowable as the value: a binding nobody
///   declared must accept `arg` and `modifiers` too, not only `value`.
#[test]
fn untyped_directive_values_stay_silent_under_both_name_policies() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    // The workspace stub omits GlobalDirectives, so use the real registry.
    let project_root = super::real_vue::create_project_case(
        "custom-directive-value-no-false-positive",
        &[(
            "src/App.vue",
            r#"<script setup lang="ts">
import type { Directive } from 'vue'
const vUntyped: Directive = () => {}
const vNotADirective = 42
</script>

<template>
  <div v-global="'anything'" />
  <div v-untyped="'anything'" />
  <div v-not-a-directive="'anything'" />
  <div v-global:code.once="['anything']" />
  <div v-untyped:code.once="['anything']" />
  <div v-not-a-directive:code.once="['anything']" />
</template>
"#,
        )],
    );

    let strict = snapshot_project_diagnostics(&project_root).expect("strict directive diagnostics");
    let config = project_root.join("tsconfig.json");
    let mut options: serde_json::Value =
        serde_json::from_slice(&std::fs::read(&config).unwrap()).unwrap();
    options["vueCompilerOptions"]["checkUnknownDirectives"] = false.into();
    std::fs::write(config, serde_json::to_vec(&options).unwrap()).unwrap();
    let relaxed =
        snapshot_project_diagnostics(&project_root).expect("relaxed directive diagnostics");
    std::fs::remove_dir_all(&project_root).unwrap();

    assert_eq!(strict.len(), 2, "{strict:?}");
    for ((file, code, message), location) in strict.iter().zip(["11:8:", "8:8:"]) {
        assert_eq!(file.as_str(), "src/App.vue");
        assert_eq!(*code, Some(2339));
        assert!(
            message.starts_with(location) && message.contains("'vGlobal'"),
            "{message}"
        );
    }
    assert!(relaxed.is_empty(), "{relaxed:?}");
}

/// Collecting the directive value is also what makes it reach the checker *at
/// all*, so an ordinary type error inside the expression is now reported —
/// member access included. This is the broader half of the change: before it,
/// `v-tooltip="user.noSuchField"` was unchecked even though vue-tsc reports it.
#[test]
fn directive_value_expression_is_checked_like_any_other_binding() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let project_root = create_project_case(
        "custom-directive-value-expression-check",
        &[(
            "src/App.vue",
            r#"<script setup lang="ts">
import type { Directive } from 'vue'
const vTooltip: Directive<HTMLElement, string> = () => {}
const user = { name: 'a' }
</script>

<template>
  <div v-tooltip="user.title" />
</template>
"#,
        )],
    );

    let snapshot = snapshot_project_diagnostics(&project_root);
    let _ = std::fs::remove_dir_all(&project_root);
    let Some(snapshot) = snapshot else {
        return;
    };

    assert_eq!(
        snapshot,
        vec![(
            String::from("src/App.vue"),
            Some(2339),
            String::from("8:24:error Property 'title' does not exist on type '{ name: string; }'."),
        )]
    );
}

/// The native and Vapor directive hooks both elide comments before checking
/// the value. The authored positions must still match the reference diagnostic.
#[test]
fn commented_custom_directives_preserve_authored_member_ranges() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let original = include_str!(
        "../../../../../../../tests/_fixtures/differential/typechecker/commented-custom-directive-value-ranges/App.vue.txt"
    );
    let vapor = include_str!(
        "../../../../../../../tests/_fixtures/differential/typechecker/commented-custom-directive-value-ranges/Vapor.vue.txt"
    );
    let config = include_str!(
        "../../../../../../../tests/_fixtures/differential/typechecker/commented-custom-directive-value-ranges/tsconfig.json.txt"
    );
    let root = super::real_vue::create_project_case(
        "commented-custom-directive-value-ranges",
        &[
            ("tsconfig.json", config),
            ("App.vue", original),
            ("Vapor.vue", vapor),
        ],
    );
    let message = "error Property 'title' does not exist on type '{ name: string; }'.";
    let expected = [
        ("App.vue", "7:32"),
        ("App.vue", "8:45"),
        ("App.vue", "10:6"),
        ("Vapor.vue", "6:32"),
        ("Vapor.vue", "7:45"),
        ("Vapor.vue", "9:6"),
    ];
    let mut expected: Vec<_> = expected
        .into_iter()
        .map(|(path, position)| {
            (
                String::from(path),
                Some(2339),
                cstr!("{position}:{message}"),
            )
        })
        .collect();
    expected.sort();
    for (name, broken) in [("clean", false), ("broken", true), ("repaired", false)] {
        for (file, source) in [("App.vue", original), ("Vapor.vue", vapor)] {
            let source = if broken {
                String::from(source)
            } else {
                String::from(source.replace("user.title", "user.name"))
            };
            std::fs::write(root.join(file), source).unwrap();
        }
        let diagnostics =
            snapshot_project_diagnostics(&root).expect("type-check actual Vue directive fixture");
        let expectation: &[_] = if broken { &expected } else { &[] };
        assert_eq!(diagnostics, expectation, "{name}");
    }
    std::fs::remove_dir_all(root).unwrap();
}
