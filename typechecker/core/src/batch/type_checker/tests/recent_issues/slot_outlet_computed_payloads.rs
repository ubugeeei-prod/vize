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

#[test]
fn computed_slot_vnode_key_matches_the_pinned_vue_comparator() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let app = r#"<script setup lang="ts">
const key = 'key' as const
const other = 'other' as const
defineSlots<{default(p:{label:string}):unknown,required(p:{key:number}):unknown}>()
</script>
<template>
  <slot :[key]="1" label="ok" />
  <slot :[other]="1" label="ok" />
  <slot name="required" :[key]="1" />
  <slot name="required" :[key]="'wrong'" />
</template>
"#;
    for vapor in [false, true] {
        let app = if vapor {
            app.replace("<script setup ", "<script setup vapor ")
        } else {
            app.to_owned()
        };
        let clean = app
            .replace(":[key]=\"1\" label", ":key=\"1\" label")
            .replace(":[other]=\"1\" label", ":key=\"1\" label")
            .replace("'wrong'", "1");
        let root = create_project_case(
            "computed-slot-vnode-key",
            &[("tsconfig.json", CONFIG), ("src/App.vue", &clean)],
        );
        assert_eq!(snapshot_project_diagnostics(&root).unwrap(), []);
        std::fs::write(root.join("src/App.vue"), &app).unwrap();
        let diagnostics = snapshot_project_diagnostics(&root).unwrap();
        assert_eq!(
            diagnostics
                .iter()
                .map(|(_, code, _)| *code)
                .collect::<Vec<_>>(),
            [Some(2353), Some(2353), Some(2418)]
        );
        std::fs::write(root.join("src/App.vue"), &clean).unwrap();
        assert_eq!(snapshot_project_diagnostics(&root).unwrap(), []);
        std::fs::remove_dir_all(root).unwrap();
    }
}

#[test]
fn computed_slot_incomplete_editor_value_does_not_hide_sibling_errors() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let app = r#"<script setup lang="ts">
const key = 'label' as const
const state = { label: 'ok' }
defineSlots<{default(p:{label:unknown}):unknown}>()
</script>
<template>
  <slot :[key]="() => {" />
  <slot :[key]="state.missing" />
</template>
"#;
    for vapor in [false, true] {
        let app = if vapor {
            app.replace("<script setup ", "<script setup vapor ")
        } else {
            app.to_owned()
        };
        let root = create_project_case(
            "computed-slot-incomplete",
            &[("tsconfig.json", CONFIG), ("src/App.vue", &app)],
        );
        let diagnostics = snapshot_project_diagnostics(&root).unwrap();
        assert_eq!(
            diagnostics,
            [
                (
                    "src/App.vue".into(),
                    None,
                    "7:17:error Error parsing JavaScript expression: Expected `}` but found `EOF`"
                        .into()
                ),
                (
                    "src/App.vue".into(),
                    Some(2339),
                    "8:23:error Property 'missing' does not exist on type '{ label: string; }'."
                        .into()
                ),
            ],
        );
        let clean = app
            .replace("() => {", "() => {}")
            .replace("state.missing", "state.label");
        std::fs::write(root.join("src/App.vue"), &clean).unwrap();
        assert_eq!(snapshot_project_diagnostics(&root).unwrap(), []);
        std::fs::remove_dir_all(root).unwrap();
    }
}

#[test]
fn unfinished_computed_slot_and_model_inputs_preserve_project_semantic_checks() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let child = "<script setup lang=\"ts\">defineProps<{label:unknown}>()</script>";
    let other = "<script setup lang=\"ts\">const bad: number = 'wrong'</script>";
    let script = r#"<script setup lang="ts">
import Child from './Child.vue'
const key = 'label' as const
const state = { label: 'ok' }
defineSlots<{default(p:{label:unknown}):unknown}>()
</script>
"#;
    for vapor in [false, true] {
        let script = if vapor {
            script.replace("<script setup ", "<script setup vapor ")
        } else {
            script.to_owned()
        };
        for (tag, directive) in [("slot", ":"), ("Child", "v-model:")] {
            for (name, value) in [
                ("key", "(state.label"),
                ("key", "state."),
                ("key", "state.label +"),
                ("key", "() => {"),
                ("state.", "state.label"),
                ("(key", "state.label"),
            ] {
                let app = format!(
                    "{script}<template><{tag} {directive}[{name}]=\"{value}\" /></template>"
                );
                let root = create_project_case(
                    "unfinished-computed-project",
                    &[
                        ("tsconfig.json", CONFIG),
                        ("src/App.vue", &app),
                        ("src/Child.vue", child),
                        ("src/Other.vue", other),
                    ],
                );
                let diagnostics = snapshot_project_diagnostics(&root).unwrap();
                let mut expected: Vec<(
                    vize_carton::CompactString,
                    Option<u32>,
                    vize_carton::CompactString,
                )> = Vec::new();
                let (column, error) = match (name, value) {
                    ("key", "(state.label") => (25, "Expected `)` but found `EOF`"),
                    ("key", "() => {") => (25, "Expected `}` but found `EOF`"),
                    ("state.", _) => (19, "Unexpected token"),
                    ("(key", _) => (19, "Expected `,` or `)` but found `]`"),
                    _ => (25, "Unexpected token"),
                };
                let offset = if tag == "Child" { 8 } else { 0 };
                expected.push((
                    "src/App.vue".into(),
                    None,
                    format!(
                        "7:{}:error Error parsing JavaScript expression: {error}",
                        column + offset
                    )
                    .into(),
                ));
                if name == "(key" {
                    expected.push(("src/App.vue".into(), None, format!("7:{}:error Template parse error: Dynamic directive argument is missing its closing `]`; inferred the argument end at the next tag boundary.", 24 + offset).into()));
                }
                if name != "key" {
                    let (code, message) = if tag == "slot" {
                        (
                            2741,
                            "7:12:error Property 'label' is missing in type '{ [x: number]: string; }' but required in type '{ label: unknown; }'.",
                        )
                    } else {
                        (
                            2345,
                            "7:12:error Argument of type '{ [x: number]: string; }' is not assignable to parameter of type '{ readonly label: unknown; } & VNodeProps & AllowedComponentProps & ComponentCustomProps & { [x: string]: unknown; } & { [x: `data${Capitalize<string>}`]: unknown; [x: `data-${string}`]: unknown; }'.\nProperty 'label' is missing in type '{ [x: number]: string; }' but required in type '{ readonly label: unknown; }'.",
                        )
                    };
                    expected.push(("src/App.vue".into(), Some(code), message.into()));
                }
                expected.push((
                    "src/Other.vue".into(),
                    Some(2322),
                    "1:31:error Type 'string' is not assignable to type 'number'.".into(),
                ));
                assert_eq!(
                    diagnostics, expected,
                    "{tag} [{name}]={value}, vapor={vapor}"
                );
                std::fs::write(
                    root.join("src/App.vue"),
                    format!(
                        "{script}<template><{tag} {directive}[key]=\"state.label\" /></template>"
                    ),
                )
                .unwrap();
                std::fs::write(root.join("src/Other.vue"), other.replace("'wrong'", "1")).unwrap();
                assert_eq!(
                    snapshot_project_diagnostics(&root).unwrap(),
                    [],
                    "{tag} [{name}]={value}, vapor={vapor}"
                );
                std::fs::remove_dir_all(root).unwrap();
            }
        }
    }
}
