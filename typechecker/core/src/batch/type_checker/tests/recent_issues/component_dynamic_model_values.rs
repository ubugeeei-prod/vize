//! A dynamic v-model's computed key supplies and checks the child's input.

use super::super::{resolve_test_tsgo_binary, snapshot_project_diagnostics};
use super::real_vue::create_project_case;

#[test]
fn dynamic_model_checks_the_computed_input_prop() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let source = include_str!(
        "../../../../../../../tests/_fixtures/differential/typechecker/component-dynamic-model-values/App.vue.txt"
    );
    let child = include_str!(
        "../../../../../../../tests/_fixtures/differential/typechecker/component-dynamic-model-values/Child.vue.txt"
    );
    for (name, app, child) in [
        ("normal", source.to_owned(), child.to_owned()),
        (
            "vapor",
            source.replace(
                "<script setup lang=\"ts\">",
                "<script setup lang=\"ts\" vapor>",
            ),
            child.replace(
                "<script setup lang=\"ts\">",
                "<script setup lang=\"ts\" vapor>",
            ),
        ),
    ] {
        let repaired = app
            .replace("v-model:[field]=\"text\"", "v-model:[field]=\"count\"")
            .replace("v-model:[model]=\"count\"", "v-model:[model]=\"text\"")
            .replace(
                "v-model:[field]=\"  holder.text\"",
                "v-model:[field]=\"  holder.count\"",
            );
        let root = create_project_case(
            &vize_carton::cstr!("component-dynamic-model-values-{name}"),
            &[
                (
                    "tsconfig.json",
                    include_str!(
                        "../../../../../../../tests/_fixtures/differential/typechecker/component-dynamic-model-values/tsconfig.json.txt"
                    ),
                ),
                ("src/Child.vue", &child),
                ("src/App.vue", &repaired),
            ],
        );
        assert_eq!(snapshot_project_diagnostics(&root).unwrap(), []);
        std::fs::write(root.join("src/App.vue"), &app).unwrap();
        let diagnostics = snapshot_project_diagnostics(&root).unwrap();
        std::fs::write(root.join("src/App.vue"), &repaired).unwrap();
        assert_eq!(snapshot_project_diagnostics(&root).unwrap(), []);
        std::fs::remove_dir_all(root).unwrap();
        assert_eq!(
            diagnostics,
            [(11, "string", "number"), (12, "number", "string"), (16, "string", "number")].map(|(line, from, to)| (
                "src/App.vue".into(),
                Some(2418),
                vize_carton::cstr!("{}:10:error Type of computed property's value is '{}', which is not assignable to type '{}'.", line, from, to),
            )),
        );
    }
}

#[test]
fn dynamic_model_infers_generic_slot_payload() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let authored = include_str!(
        "../../../../../../../tests/_fixtures/differential/typechecker/component-dynamic-model-values/GenericApp.vue.txt"
    );
    let child = include_str!(
        "../../../../../../../tests/_fixtures/differential/typechecker/component-dynamic-model-values/GenericChild.vue.txt"
    );
    for vapor in [false, true] {
        let app = if vapor {
            authored.replace("<script setup ", "<script setup vapor ")
        } else {
            authored.to_owned()
        };
        let child = if vapor {
            child.replace("<script setup ", "<script setup vapor ")
        } else {
            child.to_owned()
        };
        let repaired = app.replace("value.missing", "value.name");
        let project = create_project_case(
            "dynamic-model-generic-slot",
            &[
                (
                    "tsconfig.json",
                    include_str!(
                        "../../../../../../../tests/_fixtures/differential/typechecker/component-dynamic-model-values/tsconfig.json.txt"
                    ),
                ),
                ("src/GenericChild.vue", &child),
                ("src/GenericApp.vue", &repaired),
            ],
        );
        assert_eq!(snapshot_project_diagnostics(&project).unwrap(), []);
        std::fs::write(project.join("src/GenericApp.vue"), &app).unwrap();
        assert_eq!(
            snapshot_project_diagnostics(&project).unwrap(),
            [(
                "src/GenericApp.vue".into(),
                Some(2339),
                "9:61:error Property 'missing' does not exist on type '{ name: string; }'.".into(),
            )],
            "vapor={vapor}",
        );
        std::fs::write(project.join("src/GenericApp.vue"), &repaired).unwrap();
        assert_eq!(snapshot_project_diagnostics(&project).unwrap(), []);
        std::fs::remove_dir_all(project).unwrap();
    }
}

#[test]
fn dynamic_model_keeps_diagnostics_on_quoted_keys_and_decoded_values() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let root = create_project_case(
        "computed-model-mapping",
        &[
            (
                "tsconfig.json",
                include_str!(
                    "../../../../../../../tests/_fixtures/differential/typechecker/component-dynamic-model-values/tsconfig.json.txt"
                ),
            ),
            (
                "src/Child.vue",
                r#"<script setup lang="ts">defineProps<{count?: number}>()</script>"#,
            ),
            (
                "src/App.vue",
                r#"<script setup lang="ts">
import Child from './Child.vue'
const field = 'count' as const
const holder = {count: 1}
const keys = { ']': { field } }
</script>
<template>
  <Child v-model:[field]="holder[&quot;count&quot;].missing" />
  <Child v-model:[keys[']'].missing]="holder.count" />
</template>"#,
            ),
        ],
    );
    let diagnostics = snapshot_project_diagnostics(&root).unwrap();
    std::fs::remove_dir_all(root).unwrap();
    let actual = diagnostics
        .iter()
        .map(|(_, code, text)| (*code, text.split_once(":error ").unwrap().0))
        .collect::<Vec<_>>();
    assert_eq!(
        actual,
        [(Some(2339), "8:53"), (Some(2339), "9:29")],
        "{diagnostics:?}"
    );
}

#[test]
fn dynamic_model_retains_contained_suppression_without_leading_opt_in() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let child =
        r#"<script setup lang="ts">defineProps<{label: string, count?: string}>()</script>"#;
    let app = r#"<script setup lang="ts">
import Child from './Child.vue'
const key = 'label' as const
const items: Record<string, string> = {}
const state = {label:'ok'}
</script>
<template>
  <Child v-model:[key]="items[/* @ts-ignore */
state.missing]" :count="state.missing" />
  <Child v-model:[key]="items[/* @ts-expect-error */
state.missing] /* @ts-ignore */" :count="state.missing" />
  <Child v-model:[key]="items[/* @ts-expect-error */
state.label]" />
</template>"#;
    let other = "<script setup lang=\"ts\">const bad:number = 'wrong'</script>";
    for vapor in [false, true] {
        let dialect = |source: &str| {
            if vapor {
                source.replace("<script setup ", "<script setup vapor ")
            } else {
                source.to_owned()
            }
        };
        let app = dialect(app);
        let child = dialect(child);
        let root = create_project_case(
            "dynamic-model-contained-suppression",
            &[
                (
                    "tsconfig.json",
                    include_str!(
                        "../../../../../../../tests/_fixtures/differential/typechecker/component-dynamic-model-values/tsconfig.json.txt"
                    ),
                ),
                ("src/Child.vue", &child),
                ("src/App.vue", &app),
                ("src/Other.vue", other),
            ],
        );
        assert_eq!(
            snapshot_project_diagnostics(&root).unwrap(),
            [
                (
                    "src/App.vue".into(),
                    Some(2339),
                    "11:48:error Property 'missing' does not exist on type '{ label: string; }'."
                        .into()
                ),
                (
                    "src/App.vue".into(),
                    Some(2339),
                    "9:31:error Property 'missing' does not exist on type '{ label: string; }'."
                        .into()
                ),
                (
                    "src/App.vue".into(),
                    Some(2578),
                    "12:31:error Unused '@ts-expect-error' directive.".into()
                ),
                (
                    "src/Other.vue".into(),
                    Some(2322),
                    "1:31:error Type 'string' is not assignable to type 'number'.".into()
                ),
            ],
        );
        std::fs::remove_dir_all(root).unwrap();
    }
}

#[test]
fn dynamic_model_retains_alternate_contained_directive_spellings() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let child =
        r#"<script setup lang="ts">defineProps<{label: string, count?: string}>()</script>"#;
    let app = r#"<script setup lang="ts">
import Child from './Child.vue'
const key = 'label' as const
const items: Record<string, string> = {}
const state = {label:'ok'}
</script>
<template>
  <Child v-model:[key]="items[/** @ts-ignore */
state.missing]" :count="state.missing" />
  <Child v-model:[key]="items[/// @ts-ignore
state.missing]" />
  <Child v-model:[key]="items[/*
 ** @ts-expect-error */
state.missing] /** @ts-ignore */" :count="state.missing" />
  <Child v-model:[key]="items[/****	@ts-expect-error */
state.label]" />
  <Child v-model:[key]="items[//// @ts-ignore
state.missing]" />
  <Child v-model:[key]="items[/* * @ts-ignore */
state.missing]" />
</template>"#;
    let other = "<script setup lang=\"ts\">const bad:number = 'wrong'</script>";
    for vapor in [false, true] {
        let dialect = |source: &str| {
            if vapor {
                source.replace("<script setup ", "<script setup vapor ")
            } else {
                source.to_owned()
            }
        };
        let app = dialect(app);
        let child = dialect(child);
        let root = create_project_case(
            "dynamic-model-alternate-suppression",
            &[
                (
                    "tsconfig.json",
                    include_str!(
                        "../../../../../../../tests/_fixtures/differential/typechecker/component-dynamic-model-values/tsconfig.json.txt"
                    ),
                ),
                ("src/Child.vue", &child),
                ("src/App.vue", &app),
                ("src/Other.vue", other),
            ],
        );
        assert_eq!(
            snapshot_project_diagnostics(&root).unwrap(),
            [
                (
                    "src/App.vue".into(),
                    Some(2339),
                    "14:49:error Property 'missing' does not exist on type '{ label: string; }'."
                        .into()
                ),
                (
                    "src/App.vue".into(),
                    Some(2339),
                    "20:7:error Property 'missing' does not exist on type '{ label: string; }'."
                        .into()
                ),
                (
                    "src/App.vue".into(),
                    Some(2339),
                    "9:31:error Property 'missing' does not exist on type '{ label: string; }'."
                        .into()
                ),
                (
                    "src/App.vue".into(),
                    Some(2578),
                    "15:31:error Unused '@ts-expect-error' directive.".into()
                ),
                (
                    "src/Other.vue".into(),
                    Some(2322),
                    "1:31:error Type 'string' is not assignable to type 'number'.".into()
                ),
            ],
        );
        std::fs::remove_dir_all(root).unwrap();
    }
}
