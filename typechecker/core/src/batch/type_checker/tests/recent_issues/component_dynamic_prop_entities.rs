//! Entity-decoded dynamic prop values retain their authored diagnostic ranges.

use super::super::{resolve_test_tsgo_binary, snapshot_project_diagnostics};
use super::real_vue::create_project_case;

#[test]
fn dynamic_prop_entity_comments_keep_authored_diagnostics() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let app = include_str!(
        "../../../../../../../tests/_fixtures/differential/typechecker/component-dynamic-prop-entities/App.vue.txt"
    );
    let child = include_str!(
        "../../../../../../../tests/_fixtures/differential/typechecker/component-dynamic-prop-entities/Child.vue.txt"
    );
    let config = include_str!(
        "../../../../../../../tests/_fixtures/differential/typechecker/component-dynamic-prop-entities/tsconfig.json.txt"
    );
    for vapor in [false, true] {
        let dialect = |source: &str| {
            if vapor {
                source.replace("<script setup ", "<script setup vapor ")
            } else {
                source.to_owned()
            }
        };
        let source = dialect(app);
        let child = dialect(child);
        let repaired = source.replace("state.missing", "state.label");
        let root = create_project_case(
            "component-dynamic-prop-entities",
            &[
                ("tsconfig.json", config),
                ("src/Child.vue", &child),
                ("src/App.vue", &repaired),
            ],
        );
        assert_eq!(snapshot_project_diagnostics(&root).unwrap(), []);
        std::fs::write(root.join("src/App.vue"), &source).unwrap();
        let diagnostics = snapshot_project_diagnostics(&root).unwrap();
        std::fs::write(root.join("src/App.vue"), &repaired).unwrap();
        assert_eq!(snapshot_project_diagnostics(&root).unwrap(), []);
        std::fs::remove_dir_all(root).unwrap();
        assert_eq!(diagnostics, [(11,24),(12,44),(7,24),(8,40),(9,46)].map(|(line,column)| ("src/App.vue".into(),Some(2339),vize_carton::cstr!("{line}:{column}:error Property 'missing' does not exist on type '{{ label: string; 雪: string; }}'."))), "vapor={vapor}");
    }
}

/// Numeric entities in an authored expression are decoded by the native
/// projection. The Vue 3.3.14 checker emits syntax errors for this spelling,
/// so this is a native source-geometry regression rather than oracle parity.
#[test]
fn dynamic_prop_entity_boundaries_keep_authored_member_ranges() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let app = r#"<script setup lang="ts">
import Child from './Child.vue'
const key = 'value' as const
const state = { label: 'ok', 雪: 'snow' }
</script>
<template>
  <Child :[key]="state&#46;missing" />
  <Child :[key]="state&#x2e;missing" />
  <Child v-bind:[key]="state&#46;missing /* &quot;雪&quot; */" />
  <Child :[key]="state.missin&#103;" />
  <Child :[key]="state&#46;label" />
</template>
"#;
    let child = include_str!(
        "../../../../../../../tests/_fixtures/differential/typechecker/component-dynamic-prop-entities/Child.vue.txt"
    );
    let config = include_str!(
        "../../../../../../../tests/_fixtures/differential/typechecker/component-dynamic-prop-entities/tsconfig.json.txt"
    );
    for vapor in [false, true] {
        for newline in ["\n", "\r\n"] {
            let source = if vapor {
                app.replace("<script setup ", "<script setup vapor ")
            } else {
                app.to_owned()
            }
            .replace('\n', newline);
            let repaired = source
                .replace("missing", "label")
                .replace("missin&#103;", "labe&#108;");
            let root = create_project_case(
                "component-dynamic-prop-entity-boundaries",
                &[
                    ("tsconfig.json", config),
                    ("src/App.vue", &repaired),
                    ("src/Child.vue", child),
                ],
            );
            assert_eq!(snapshot_project_diagnostics(&root).unwrap(), []);
            std::fs::write(root.join("src/App.vue"), &source).unwrap();
            let diagnostics = snapshot_project_diagnostics(&root).unwrap();
            std::fs::write(root.join("src/App.vue"), &repaired).unwrap();
            assert_eq!(snapshot_project_diagnostics(&root).unwrap(), []);
            std::fs::remove_dir_all(root).unwrap();
            assert_eq!(diagnostics, [(10,24),(7,28),(8,29),(9,34)].map(|(line,column)| ("src/App.vue".into(),Some(2339),vize_carton::cstr!("{line}:{column}:error Property 'missing' does not exist on type '{{ label: string; 雪: string; }}'."))), "vapor={vapor}, newline={newline:?}");
        }
    }
}

#[test]
fn dynamic_prop_single_entity_reports_unknown_names() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let app = r#"<script setup lang="ts">
import Child from './Child.vue'
const key = 'value' as const
</script>
<template>
  <Child :[key]="&#109;" />
  <Child v-bind:[key]='&#120;' />
</template>"#;
    let child = include_str!(
        "../../../../../../../tests/_fixtures/differential/typechecker/component-dynamic-prop-entities/Child.vue.txt"
    );
    let config = include_str!(
        "../../../../../../../tests/_fixtures/differential/typechecker/component-dynamic-prop-entities/tsconfig.json.txt"
    );
    let root = create_project_case(
        "dynamic-prop-single-entity",
        &[
            ("tsconfig.json", config),
            ("src/App.vue", app),
            ("src/Child.vue", child),
        ],
    );
    let diagnostics = snapshot_project_diagnostics(&root).unwrap();
    std::fs::remove_dir_all(root).unwrap();
    assert_eq!(
        diagnostics,
        [("6:18", "m"), ("7:24", "x")].map(|(position, name)| (
            "src/App.vue".into(),
            Some(2339),
            vize_carton::cstr!(
                "{position}:error Property '{name}' does not exist on the component instance."
            ),
        ))
    );
}

/// vue-tsc 3.3.14 checks each free read, including repeated names. Offsets
/// are in the authored attribute, even for a decoded multibyte prefix.
#[test]
fn bound_instance_reads_after_entities_keep_each_authored_position() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let app = r#"<script setup lang="ts">
import Foo from './Child.vue'
const key = 'value' as const
const ok = 'ok'
</script>
<template>
<Foo :[key]="'&nbsp;' + nope" />
<Foo :value="'&nbsp;' + nope" />
<div :title="'&nbsp;' + nope + nope" />
<div :title="'雪&nbsp;' + nope + other" />
<div v-for="nope in [ok]" :title="'&nbsp;' + nope" />
<div :title="'&nbsp;' + [1].map(nope => nope) + nope" />
<div :title="'&nbsp;' + nope + 'nope'" />
<div :title="nope" />
</template>
"#;
    let child = include_str!(
        "../../../../../../../tests/_fixtures/differential/typechecker/component-dynamic-prop-entities/Child.vue.txt"
    );
    let config = include_str!(
        "../../../../../../../tests/_fixtures/differential/typechecker/component-dynamic-prop-entities/tsconfig.json.txt"
    );
    for vapor in [false, true] {
        let source = if vapor {
            app.replace("<script setup ", "<script setup vapor ")
        } else {
            app.to_owned()
        };
        let root = create_project_case(
            "bound-instance-entity-positions",
            &[
                ("tsconfig.json", config),
                ("src/Child.vue", child),
                ("src/App.vue", &source),
            ],
        );
        let diagnostics = snapshot_project_diagnostics(&root).unwrap();
        let repaired = source.replace("const ok", "const nope = '', other = ''\nconst ok");
        std::fs::write(root.join("src/App.vue"), repaired).unwrap();
        let clean = snapshot_project_diagnostics(&root).unwrap();
        std::fs::remove_dir_all(root).unwrap();
        assert_eq!(clean, [], "vapor={vapor}");
        let expected = [
            (10, 26, "nope"),
            (10, 33, "other"),
            (12, 49, "nope"),
            (13, 25, "nope"),
            (14, 14, "nope"),
            (7, 25, "nope"),
            (8, 25, "nope"),
            (9, 25, "nope"),
            (9, 32, "nope"),
        ]
        .map(|(line, column, name)| {
            let message = vize_carton::cstr!(
                "{line}:{column}:error Property '{name}' does not exist on the component instance."
            );
            ("src/App.vue".into(), Some(2339), message)
        });
        assert_eq!(diagnostics, expected, "vapor={vapor}");
    }
}
