//! Computed entry recovery retains comments and independent project errors.

use super::super::{create_project_case, resolve_test_tsgo_binary, snapshot_project_diagnostics};

const CONFIG: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/typechecker/slot-outlet-computed-payloads/tsconfig.json.txt"
));

#[test]
fn computed_slot_and_model_terminal_comments_keep_typed_payload_checks() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let child = "<script setup lang=\"ts\">defineProps<{label:string}>()</script>";
    let other = "<script setup lang=\"ts\">const bad: number = 'wrong'</script>";
    let script = r#"<script setup lang="ts">
import Child from './Child.vue'
const key = 'label' as const
const state = { label: 'ok', count: 1 }
function touch() {}
defineSlots<{default(p:{label:string}):unknown}>()
</script>
"#;
    for vapor in [false, true] {
        let script = if vapor {
            script.replace("<script setup ", "<script setup vapor ")
        } else {
            script.to_owned()
        };
        for (tag, directive) in [("slot", ":"), ("Child", "v-model:")] {
            let app = format!(
                "{script}<template>\n  <{tag} {directive}[key]=\"state.count // TODO.\" />\n  <{tag} {directive}[key]=\"touch(), state.count // note\" />\n  <{tag} {directive}[key]=\"touch(), state.label // note\" />\n</template>"
            );
            let root = create_project_case(
                "computed-terminal-comment",
                &[
                    ("tsconfig.json", CONFIG),
                    ("src/App.vue", &app),
                    ("src/Child.vue", child),
                    ("src/Other.vue", other),
                ],
            );
            let diagnostics = snapshot_project_diagnostics(&root).unwrap();
            let column = if tag == "slot" { 9 } else { 10 };
            assert_eq!(diagnostics, [
                ("src/App.vue".into(), Some(2418), format!("10:{column}:error Type of computed property's value is 'number', which is not assignable to type 'string'.").into()),
                ("src/App.vue".into(), Some(2418), format!("9:{column}:error Type of computed property's value is 'number', which is not assignable to type 'string'.").into()),
                ("src/Other.vue".into(), Some(2322), "1:31:error Type 'string' is not assignable to type 'number'.".into()),
            ], "{tag}, vapor={vapor}");
            std::fs::write(
                root.join("src/App.vue"),
                app.replace("state.count", "state.label"),
            )
            .unwrap();
            std::fs::write(root.join("src/Other.vue"), other.replace("'wrong'", "1")).unwrap();
            assert_eq!(snapshot_project_diagnostics(&root).unwrap(), []);
            std::fs::remove_dir_all(root).unwrap();
        }
    }
}

#[test]
fn computed_slot_and_model_empty_or_commented_unfinished_inputs_keep_other_file() {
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
                ("", "state.label"),
                (" ", "state.label"),
                ("key", "state. // unfinished"),
                ("key", "state.label + // unfinished"),
                ("key", "// comment only"),
            ] {
                let app = format!(
                    "{script}<template><{tag} {directive}[{name}]=\"{value}\" /></template>"
                );
                let root = create_project_case(
                    "computed-empty-comment-recovery",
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
                let offset = if tag == "Child" { 8 } else { 0 };
                if name == " " {
                    expected.push(("src/App.vue".into(), None, format!("7:{}:error Template parse error: Dynamic directive argument is missing its closing `]`; inferred the argument end at the next tag boundary.", 19 + offset).into()));
                } else if name == "key" && value != "// comment only" {
                    expected.push((
                        "src/App.vue".into(),
                        None,
                        format!(
                            "7:{}:error Error parsing JavaScript expression: Unexpected token",
                            25 + offset
                        )
                        .into(),
                    ));
                }
                if tag == "slot" && name.is_empty() {
                    expected.push(("src/App.vue".into(), Some(2741), "7:12:error Property 'label' is missing in type '{ [x: number]: string; }' but required in type '{ label: unknown; }'.".into()));
                } else if tag == "slot" && name == " " {
                    expected.push(("src/App.vue".into(), Some(2353), "7:20:error Object literal may only specify known properties, and '\"]\"' does not exist in type '{ label: unknown; }'.".into()));
                } else if tag == "Child" && name != "key" {
                    let actual = if name.is_empty() {
                        "{ [x: number]: string; }"
                    } else {
                        "{ \"onUpdate:modelValue\": never; \"]\": string; }"
                    };
                    expected.push(("src/App.vue".into(), Some(2345), format!("7:12:error Argument of type '{actual}' is not assignable to parameter of type '{{ readonly label: unknown; }} & VNodeProps & AllowedComponentProps & ComponentCustomProps & {{ [x: string]: unknown; }} & {{ [x: `data${{Capitalize<string>}}`]: unknown; [x: `data-${{string}}`]: unknown; }}'.\nProperty 'label' is missing in type '{actual}' but required in type '{{ readonly label: unknown; }}'.").into()));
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
                assert_eq!(snapshot_project_diagnostics(&root).unwrap(), []);
                std::fs::remove_dir_all(root).unwrap();
            }
        }
    }
}

#[test]
fn computed_reserved_values_with_comments_and_legacy_loops_keep_project_diagnostics() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let child = "<script setup lang=\"ts\">defineProps<{label:string}>()</script>";
    let other = "<script setup lang=\"ts\">const bad: number = 'wrong'</script>";
    let script = r#"<script setup lang="ts">
import Child from './Child.vue'
defineProps<{from:string; count:number}>()
const key = 'label' as const
const rows = [{ label: 'ok' }]
defineSlots<{default(p:{label:string}):unknown}>()
</script>
"#;
    for vapor in [false, true] {
        let script = if vapor {
            script.replace("<script setup ", "<script setup vapor ")
        } else {
            script.to_owned()
        };
        for (tag, directive) in [("slot", ":"), ("Child", "v-model:")] {
            let app = format!(
                "{script}<template>\n  <{tag} {directive}[key]=\"from // note\" />\n  <{tag} {directive}[key]=\"count // note\" />\n  <div v-for=\"row in rows // TODO.\">{{{{ row.label }}}}</div>\n</template>"
            );
            let root = create_project_case(
                "computed-reserved-comments-loop",
                &[
                    ("tsconfig.json", CONFIG),
                    ("src/App.vue", &app),
                    ("src/Child.vue", child),
                    ("src/Other.vue", other),
                ],
            );
            let diagnostics = snapshot_project_diagnostics(&root).unwrap();
            let column = if tag == "slot" { 9 } else { 10 };
            // The legacy loop parser already reports the terminal-comment
            // source; preserving that authored diagnostic is intentional.
            assert_eq!(diagnostics, [
                ("src/App.vue".into(), None, "11:22:error Error parsing JavaScript expression: Unexpected token".into()),
                ("src/App.vue".into(), Some(2418), format!("10:{column}:error Type of computed property's value is 'number', which is not assignable to type 'string'.").into()),
                ("src/Other.vue".into(), Some(2322), "1:31:error Type 'string' is not assignable to type 'number'.".into()),
            ], "{tag}, vapor={vapor}");
            std::fs::write(
                root.join("src/App.vue"),
                app.replace("count // note", "from // note")
                    .replace("rows // TODO.", "rows"),
            )
            .unwrap();
            std::fs::write(root.join("src/Other.vue"), other.replace("'wrong'", "1")).unwrap();
            assert_eq!(snapshot_project_diagnostics(&root).unwrap(), []);
            std::fs::remove_dir_all(root).unwrap();
        }
    }
}
