//! Computed slot outlet keys participate in declared and inferred payloads.

use super::super::{create_project_case, resolve_test_tsgo_binary, snapshot_project_diagnostics};

const DECLARED: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/typechecker/slot-outlet-computed-payloads/Declared.vue.txt"
));
const CHILD: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/typechecker/slot-outlet-computed-payloads/Child.vue.txt"
));
const PARENT: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/typechecker/slot-outlet-computed-payloads/Parent.vue.txt"
));
const CONFIG: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/typechecker/slot-outlet-computed-payloads/tsconfig.json.txt"
));

#[test]
fn computed_slot_outlet_payloads_preserve_declared_and_inferred_diagnostics() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    for vapor in [false, true] {
        let dialect = |source: &str| {
            if vapor {
                source.replace("<script setup ", "<script setup vapor ")
            } else {
                source.to_owned()
            }
        };
        let declared = dialect(DECLARED);
        let child = dialect(CHILD);
        let parent = dialect(PARENT);
        let repaired = declared
            .replace("state.count", "state.label")
            .replace("[otherKey]", "[key]")
            .replace("[broadKey]", "[key]")
            .replace("[keyBad]", "[key]")
            .replace("state.missing", "state.label")
            .replace(
                " :[key]=\"state.label\" :label=\"state.label\"",
                " :[key]=\"state.label\"",
            );
        let parent_clean = parent.replace("label.missing", "label.length");
        let root = create_project_case(
            "slot-outlet-computed-payloads",
            &[
                ("tsconfig.json", CONFIG),
                ("src/Declared.vue", &repaired),
                ("src/Child.vue", &child),
                ("src/Parent.vue", &parent_clean),
            ],
        );
        assert_eq!(snapshot_project_diagnostics(&root).unwrap(), []);
        std::fs::write(root.join("src/Declared.vue"), &declared).unwrap();
        std::fs::write(root.join("src/Parent.vue"), &parent).unwrap();
        let diagnostics = snapshot_project_diagnostics(&root).unwrap();
        // The pinned native checker reports missing required members as
        // TS2741, whereas TS 6.0.3 reports TS2345 on the same call/position.
        // Keep the actual compiler diagnostics; do not normalize the codes.
        assert_eq!(diagnostics, vec![
            ("src/Declared.vue".into(), Some(1117), "16:31:error An object literal cannot have multiple properties with the same name.".into()),
            ("src/Declared.vue".into(), Some(2322), "17:10:error Type 'number' is not assignable to type 'string'.".into()),
            ("src/Declared.vue".into(), Some(2339), "15:35:error Property 'missing' does not exist on type '{ label: string; count: number; 雪: string; }'.".into()),
            ("src/Declared.vue".into(), Some(2353), "12:9:error Object literal may only specify known properties, and '[otherKey]' does not exist in type '{ label: string; }'.".into()),
            ("src/Declared.vue".into(), Some(2418), "11:9:error Type of computed property's value is 'number', which is not assignable to type 'string'.".into()),
            ("src/Declared.vue".into(), Some(2464), "14:9:error A computed property name must be of type 'string', 'number', 'symbol', or 'any'.".into()),
            ("src/Declared.vue".into(), Some(2741), "13:4:error Property 'label' is missing in type '{ [x: string]: string; }' but required in type '{ label: string; }'.".into()),
            ("src/Declared.vue".into(), Some(2741), "14:4:error Property 'label' is missing in type '{}' but required in type '{ label: string; }'.".into()),
            ("src/Parent.vue".into(), Some(2339), "4:72:error Property 'missing' does not exist on type 'string'.".into()),
        ], "vapor={vapor}");
        std::fs::write(root.join("src/Declared.vue"), &repaired).unwrap();
        std::fs::write(root.join("src/Parent.vue"), &parent_clean).unwrap();
        assert_eq!(snapshot_project_diagnostics(&root).unwrap(), []);
        std::fs::remove_dir_all(root).unwrap();
    }
}

#[test]
fn computed_slot_outlet_disabled_check_keeps_standalone_key_and_value_reads() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let app = r#"<script setup lang="ts">
const keys = { label: 'label' as const }
const state = { label: 'ok' }
defineSlots<{default(props:{label:string}):unknown}>()
</script>
<template><slot :[keys.missing]="state.missing" /></template>
"#;
    let config = CONFIG.replace(
        "\"strictTemplates\": true",
        "\"strictTemplates\": true, \"checkSlotOutletProps\": false",
    );
    let root = create_project_case(
        "computed-slot-disabled",
        &[("tsconfig.json", &config), ("src/App.vue", app)],
    );
    let diagnostics = snapshot_project_diagnostics(&root).unwrap();
    assert_eq!(
        diagnostics,
        vec![
            (
                "src/App.vue".into(),
                Some(2339),
                "6:24:error Property 'missing' does not exist on type '{ label: \"label\"; }'."
                    .into()
            ),
            (
                "src/App.vue".into(),
                Some(2339),
                "6:40:error Property 'missing' does not exist on type '{ label: string; }'.".into()
            )
        ]
    );
    std::fs::remove_dir_all(root).unwrap();
}

#[test]
fn computed_slot_outlet_uses_the_template_alias_scope() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let app = r#"<script setup lang="ts">
const rows = [{ key: 'label' as const, text: 'hello' }]
defineSlots<{default(props:{label:string}):unknown}>()
</script>
<template>
  <template v-for="row in rows" :key="row.key">
    <slot v-if="row.text" :[row.key]="row.text" />
    <slot :[row.key]="row.missing" />
  </template>
</template>
"#;
    let clean = app.replace("row.missing", "row.text");
    let root = create_project_case(
        "computed-slot-alias",
        &[("tsconfig.json", CONFIG), ("src/App.vue", &clean)],
    );
    assert_eq!(snapshot_project_diagnostics(&root).unwrap(), []);
    std::fs::write(root.join("src/App.vue"), app).unwrap();
    let diagnostics = snapshot_project_diagnostics(&root).unwrap();
    assert_eq!(diagnostics, [("src/App.vue".into(),Some(2339),"8:27:error Property 'missing' does not exist on type '{ key: \"label\"; text: string; }'.".into())]);
    std::fs::write(root.join("src/App.vue"), &clean).unwrap();
    assert_eq!(snapshot_project_diagnostics(&root).unwrap(), []);
    std::fs::remove_dir_all(root).unwrap();
}
