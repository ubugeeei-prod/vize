//! `strictVModel` reaches the Content Mapper projection (#11643).
//!
//! `vize check` checks what a component `v-model` writes back under
//! `strictVModel` or `strictTemplates`. The mapper read neither, so the
//! `update:modelValue` payload check was never emitted and TypeScript reported
//! nothing for a payload that does not fit the bound ref.

use std::path::Path;

use super::super::generate_vue_content_mapper_transform_with_options;
use super::ContentMapperProjectConfiguration;

const PAGE: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/typechecker/strict-v-model-mapper-11643/Page.vue.txt"
));

/// The write-back statement `model_update` emits for the bound target.
const WRITE_BACK: &str = "(undefined as unknown as (__R_climate extends Readonly<import(\"vue\").Ref<unknown>> ? __R_climate : __R_climate extends import(\"vue\").WritableComputedRef<unknown> ? __R_climate : __R_climate extends import(\"vue\").ComputedRef<unknown> ? __R_climate : __R_climate extends import(\"vue\").Ref<unknown> ? __R_climate : Extract<__R_climate, Readonly<import(\"vue\").Ref<unknown>>> | { value: typeof climate })).value = __";

fn projection(vue_compiler_options: &str) -> vize_shared_lib::String {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("tsconfig.json");
    std::fs::write(
        &path,
        vize_shared_lib::cstr!(r#"{{"vueCompilerOptions":{{{vue_compiler_options}}}}}"#).as_str(),
    )
    .unwrap();
    let configuration = ContentMapperProjectConfiguration::load(&path).unwrap();
    generate_vue_content_mapper_transform_with_options(
        Path::new("src/Page.vue"),
        PAGE,
        configuration.transform_options,
    )
    .unwrap()
    .text
}

#[test]
fn strict_templates_checks_the_model_write_back() {
    let text = projection(r#""strictTemplates": true"#);
    assert_eq!(text.matches(WRITE_BACK).count(), 1, "{text}");
}

#[test]
fn strict_v_model_overrides_strict_templates() {
    let on = projection(r#""strictVModel": true"#);
    assert_eq!(on.matches(WRITE_BACK).count(), 1, "{on}");
    let off = projection(r#""strictTemplates": true, "strictVModel": false"#);
    assert_eq!(off.matches(WRITE_BACK).count(), 0, "{off}");
}

#[test]
fn default_options_leave_the_model_write_back_unchecked() {
    let text = projection("");
    assert_eq!(text.matches(WRITE_BACK).count(), 0, "{text}");
}

const MISSING: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/typechecker/strict-v-model-mapper-11643/MissingTarget.vue.txt"
));

/// `protocol::DIRECTIVE_POLICY_IGNORE`.
const IGNORE: usize = 0;

/// Whether an IGNORE directive suppresses a diagnostic starting at `at`.
fn ignored(transform: &crate::ContentMapperTransform, at: usize) -> bool {
    transform
        .diagnostic_directives
        .iter()
        .flat_map(|table| &table.directives)
        .any(|directive| {
            let [_, _, start, end, policy, _] = directive.0;
            policy == IGNORE && start <= at && at < end
        })
}

/// The write-back reads the target as well as writing it, so it owns the
/// target's own errors. The props literal's copy of the target is its echo,
/// or `state.missing` would report TS2339 once per copy.
#[test]
fn write_back_owns_the_bound_target_diagnostics() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("tsconfig.json");
    std::fs::write(&path, r#"{"vueCompilerOptions":{"strictTemplates":true}}"#).unwrap();
    let configuration = ContentMapperProjectConfiguration::load(&path).unwrap();
    let transform = generate_vue_content_mapper_transform_with_options(
        Path::new("src/Page.vue"),
        MISSING,
        configuration.transform_options,
    )
    .unwrap();
    let text = transform.text.as_str();
    let write_back = text.find("state.missing = __").expect("write-back");
    let literals = text
        .match_indices("\"modelValue\": state.missing")
        .map(|(at, _)| at + "\"modelValue\": ".len())
        .collect::<Vec<_>>();
    let authored = MISSING.find("state.missing").unwrap();
    let maps_authored = |at: usize| {
        transform.mappings.iter().any(|span| {
            let [generated, length, original, original_length, _, _] = span.0;
            generated == at
                && length == "state.missing".len()
                && original == authored
                && original_length == "state.missing".len()
        })
    };
    assert!(
        maps_authored(write_back) && !ignored(&transform, write_back),
        "{text}"
    );
    // The inference copy is inert and unmapped. The ordinary props copy keeps
    // its authored mapping, and both echoes suppress the target diagnostic.
    assert_eq!(
        literals
            .iter()
            .map(|&at| maps_authored(at))
            .collect::<Vec<_>>(),
        [false, true],
        "{text}"
    );
    assert_eq!(
        literals
            .iter()
            .map(|&at| ignored(&transform, at))
            .collect::<Vec<_>>(),
        [true, true],
        "{text}"
    );
}

#[test]
fn readonly_model_writeback_preserves_the_exact_token_in_both_modes() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("tsconfig.json");
    std::fs::write(&path, r#"{"vueCompilerOptions":{"strictTemplates":true}}"#).unwrap();
    let configuration = ContentMapperProjectConfiguration::load(&path).unwrap();
    let source = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/differential/typechecker/readonly-computed-model/App.vue.txt"
    ));
    let authored = source.find("ro /* tail */").unwrap();
    for check in [true, false] {
        let result = generate_vue_content_mapper_transform_with_options(
            Path::new("App.vue"),
            source,
            configuration.transform_options.with_diagnostics_only(check),
        )
        .unwrap();
        let generated = result
            .text
            .find(".value = __Child_3_model_modelValue_value;")
            .unwrap()
            + 1;
        let spans = result
            .mappings
            .iter()
            .filter(|span| span.0[0] == generated)
            .map(|span| (span.0[1], span.0[2], span.0[3]))
            .collect::<Vec<_>>();
        assert_eq!(spans, [(5, authored, 2)]);
    }
}

#[test]
fn synthetic_value_never_owns_editor_features_for_a_binding_named_value() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("tsconfig.json");
    std::fs::write(&path, r#"{"vueCompilerOptions":{"strictTemplates":true}}"#).unwrap();
    let configuration = ContentMapperProjectConfiguration::load(&path).unwrap();
    for binding in ["value", "val", "readonlyCounter"] {
        let source = vize_shared_lib::cstr!(
            r#"<script setup lang="ts">
import Child from './Child.vue'
import {{ computed }} from 'vue'
const {binding} = computed(() => 1)
</script>
<template><Child v-model="{binding} /* tail */" /></template>"#
        );
        let authored = source.find(" /* tail */").unwrap() - binding.len();
        for check in [true, false] {
            let result = generate_vue_content_mapper_transform_with_options(
                Path::new("App.vue"),
                &source,
                configuration.transform_options.with_diagnostics_only(check),
            )
            .unwrap();
            let alias = result
                .text
                .find(".value = __Child_0_model_modelValue_value;")
                .unwrap()
                + 1;
            let owners = result
                .mappings
                .iter()
                .filter(|span| span.0[0] == alias)
                .map(|span| span.0)
                .collect::<Vec<_>>();
            // Protocol-v1 Atom, with no editor features.
            assert_eq!(
                owners,
                [[alias, 5, authored, binding.len(), 1, 0]],
                "{binding}"
            );
            if !check {
                assert!(
                    result.mappings.iter().any(|span| {
                        let [start, len, original, width, kind, features] = span.0;
                        original == authored
                            && width == binding.len()
                            && kind == 0
                            && features != 0
                            && result.text.get(start..start + len) == Some(binding)
                    }),
                    "{binding}"
                );
            }
        }
    }
}
