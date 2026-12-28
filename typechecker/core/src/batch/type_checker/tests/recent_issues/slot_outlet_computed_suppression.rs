//! Authored suppression directives never cross computed payload entries.
use super::super::{resolve_test_tsgo_binary, snapshot_project_diagnostics};
use super::real_vue::create_project_case;
const CONFIG: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/typechecker/slot-outlet-computed-payloads/tsconfig.json.txt"
));
#[test]
fn computed_suppression_comments_keep_sibling_and_other_file_errors() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let other = "<script setup lang=\"ts\">const bad:number = 'wrong'</script>";
    let script = r#"<script setup lang="ts">
const key = 'label' as const
const state = {label:'ok'}
</script>
"#;
    for vapor in [false, true] {
        let script = if vapor {
            script.replace("<script setup ", "<script setup vapor ")
        } else {
            script.to_owned()
        };
        let app = format!(
            "{script}<template>\n  <slot :[key]=\"state.label /* @ts-ignore */\" :count=\"state.missing\" />\n  <slot :[key]=\"state.label /* @ts-expect-error */\" :count=\"state.missing\" />\n  <slot :[key]=\"state.label // @ts-ignore\" :count=\"state.missing\" />\n  <slot :[key]=\"state.label /* @ts-nocheck */\" :count=\"state.missing\" />\n  <slot :[key]=\"'/* @ts-ignore */'\" :count=\"state.missing\" />\n</template>"
        );
        let root = create_project_case(
            "computed-suppression-isolation",
            &[
                ("tsconfig.json", CONFIG),
                ("src/App.vue", &app),
                ("src/Other.vue", other),
            ],
        );
        let diagnostics = snapshot_project_diagnostics(&root).unwrap();
        assert_eq!(
            diagnostics,
            [
                (
                    "src/App.vue".into(),
                    Some(2339),
                    "10:51:error Property 'missing' does not exist on type '{ label: string; }'."
                        .into()
                ),
                (
                    "src/App.vue".into(),
                    Some(2339),
                    "6:61:error Property 'missing' does not exist on type '{ label: string; }'."
                        .into()
                ),
                (
                    "src/App.vue".into(),
                    Some(2339),
                    "7:67:error Property 'missing' does not exist on type '{ label: string; }'."
                        .into()
                ),
                (
                    "src/App.vue".into(),
                    Some(2339),
                    "8:58:error Property 'missing' does not exist on type '{ label: string; }'."
                        .into()
                ),
                (
                    "src/App.vue".into(),
                    Some(2339),
                    "9:62:error Property 'missing' does not exist on type '{ label: string; }'."
                        .into()
                ),
                (
                    "src/Other.vue".into(),
                    Some(2322),
                    "1:31:error Type 'string' is not assignable to type 'number'.".into()
                ),
            ]
        );
        std::fs::write(
            root.join("src/App.vue"),
            app.replace("state.missing", "state.label"),
        )
        .unwrap();
        std::fs::write(root.join("src/Other.vue"), other.replace("'wrong'", "1")).unwrap();
        assert_eq!(snapshot_project_diagnostics(&root).unwrap(), []);
        std::fs::remove_dir_all(root).unwrap();
    }
}

#[test]
fn computed_leading_suppression_stays_on_its_binding() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let other = "<script setup lang=\"ts\">const bad:number = 'wrong'</script>";
    let app = r#"<script setup lang="ts">
const key = 'label' as const
const state = {label:'ok'}
</script>
<template>
  <slot :[key]="/* @ts-ignore */
state.missing" :count="state.missing" />
  <slot :[key]="/* @ts-expect-error */
state.missing" :count="state.missing" />
  <slot :[key]="/* @ts-expect-error */
state.label" :count="state.missing" />
</template>"#;
    for vapor in [false, true] {
        let app = if vapor {
            app.replace("<script setup ", "<script setup vapor ")
        } else {
            app.to_owned()
        };
        let root = create_project_case(
            "computed-leading-suppression",
            &[
                ("tsconfig.json", CONFIG),
                ("src/App.vue", &app),
                ("src/Other.vue", other),
            ],
        );
        let rows = snapshot_project_diagnostics(&root).unwrap();
        assert_eq!(
            rows,
            [
                (
                    "src/App.vue".into(),
                    Some(2339),
                    "11:28:error Property 'missing' does not exist on type '{ label: string; }'."
                        .into()
                ),
                (
                    "src/App.vue".into(),
                    Some(2339),
                    "7:30:error Property 'missing' does not exist on type '{ label: string; }'."
                        .into()
                ),
                (
                    "src/App.vue".into(),
                    Some(2339),
                    "9:30:error Property 'missing' does not exist on type '{ label: string; }'."
                        .into()
                ),
                (
                    "src/App.vue".into(),
                    Some(2578),
                    "10:17:error Unused '@ts-expect-error' directive.".into()
                ),
                (
                    "src/Other.vue".into(),
                    Some(2322),
                    "1:31:error Type 'string' is not assignable to type 'number'.".into()
                ),
            ]
        );
        std::fs::remove_dir_all(root).unwrap();
    }
}

#[test]
fn computed_leading_ignore_preserves_inferred_parent_payload_type() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let child = r#"<script setup lang="ts">
const key = 'label' as const
const state = {label:'ok'}
</script>
<template><slot :[key]="/* @ts-ignore */
state.label" /></template>"#;
    let parent = r#"<script setup lang="ts">
import Child from './Child.vue'
</script>
<template><Child v-slot="{ label }">{{ label.toUpperCase() }} {{ label.missing }}</Child></template>"#;
    for vapor in [false, true] {
        let dialect = |source: &str| {
            if vapor {
                source.replace("<script setup ", "<script setup vapor ")
            } else {
                source.to_owned()
            }
        };
        let child = dialect(child);
        let parent = dialect(parent);
        let root = create_project_case(
            "computed-leading-parent",
            &[
                ("tsconfig.json", CONFIG),
                ("src/Child.vue", &child),
                ("src/Parent.vue", &parent),
            ],
        );
        assert_eq!(
            snapshot_project_diagnostics(&root).unwrap(),
            [(
                "src/Parent.vue".into(),
                Some(2339),
                "4:72:error Property 'missing' does not exist on type 'string'.".into()
            ),]
        );
        std::fs::write(
            root.join("src/Parent.vue"),
            parent.replace("label.missing", "label.length"),
        )
        .unwrap();
        assert_eq!(snapshot_project_diagnostics(&root).unwrap(), []);
        std::fs::remove_dir_all(root).unwrap();
    }
}

#[test]
fn computed_leading_opt_in_keeps_callback_local_suppressions() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let other = "<script setup lang=\"ts\">const bad:number = 'wrong'</script>";
    let app = r#"<script setup lang="ts">
const key = 'label' as const
const state = {label:'ok'}
</script>
<template>
  <slot :[key]="/* @ts-ignore */
() => {
  // @ts-ignore
  return state.missing
}" :count="state.missing" />
  <slot :[key]="/* @ts-ignore */
() => {
  // @ts-expect-error
  return state.missing
} /* @ts-ignore */" :count="state.missing" />
  <slot :[key]="/* @ts-ignore */
() => {
  // @ts-expect-error
  return state.label
}" :count="state.label" />
  <slot :[key]="() => {
  // @ts-ignore
  return state.missing
}" :count="state.label" />
</template>"#;
    for vapor in [false, true] {
        let app = if vapor {
            app.replace("<script setup ", "<script setup vapor ")
        } else {
            app.to_owned()
        };
        let root = create_project_case(
            "computed-local-suppression",
            &[
                ("tsconfig.json", CONFIG),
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
                    "10:18:error Property 'missing' does not exist on type '{ label: string; }'."
                        .into()
                ),
                (
                    "src/App.vue".into(),
                    Some(2339),
                    "15:35:error Property 'missing' does not exist on type '{ label: string; }'."
                        .into()
                ),
                (
                    "src/App.vue".into(),
                    Some(2339),
                    "23:16:error Property 'missing' does not exist on type '{ label: string; }'."
                        .into()
                ),
                (
                    "src/App.vue".into(),
                    Some(2578),
                    "18:3:error Unused '@ts-expect-error' directive.".into()
                ),
                (
                    "src/Other.vue".into(),
                    Some(2322),
                    "1:31:error Type 'string' is not assignable to type 'number'.".into()
                ),
            ]
        );
        std::fs::remove_dir_all(root).unwrap();
    }
}
