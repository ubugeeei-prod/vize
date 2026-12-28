//! Existing hard-keyword prop reads survive computed payload transfer.
use super::super::{resolve_test_tsgo_binary, snapshot_project_diagnostics};
use super::real_vue::create_project_case;
const CONFIG: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/typechecker/slot-outlet-computed-payloads/tsconfig.json.txt"
));

#[test]
fn computed_reserved_keyword_reads_preserve_inference_and_contextual_errors() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let other = "<script setup lang=\"ts\">const bad:number = 'wrong'</script>";
    let child = "<script setup lang=\"ts\">defineProps<{label:number}>()</script>";
    let script = r#"<script setup lang="ts">
import Child from './Child.vue'
defineProps<{class:'label',new:string,true:number,from:string}>()
const key = 'label' as const
const holder = { class: 'ok' }
</script>
"#;
    for vapor in [false, true] {
        let script = if vapor {
            script.replace("<script setup ", "<script setup vapor ")
        } else {
            script.to_owned()
        };
        // Inferred outlets must retain the actual payload type, not any.
        let app = format!(
            "{script}<template>\n  <slot :[key]=\"class\" />\n  <slot :[key]=\"class + true\" />\n  <slot :[key]=\"true\" />\n  <slot :[class]=\"new\" />\n  <slot :[key]=\"new\" />\n  <slot :[key]=\"class.missing\" />\n  <slot :[key]=\"class // note\" />\n  <slot :[key]=\"class {{ value = 1 }}\" />\n  <slot :[key]=\"holder.class\" />\n  <slot :[key]=\"/class|new/.source\" />\n  <slot :[key]=\"((from: number) => from)(1)\" />\n  <slot v-for=\"from in [1]\" :[key]=\"from\" />\n  <Child v-model:[key]=\"class\" />\n</template>"
        );
        let root = create_project_case(
            "computed-reserved-keywords",
            &[
                ("tsconfig.json", CONFIG),
                ("src/App.vue", &app),
                ("src/Other.vue", other),
                ("src/Child.vue", child),
            ],
        );
        let diagnostics = snapshot_project_diagnostics(&root).unwrap();
        assert_eq!(diagnostics,[
            ("src/App.vue".into(),Some(2339),"13:23:error Property 'missing' does not exist on type '\"label\"'.".into()),
            ("src/App.vue".into(),Some(2418),"20:10:error Type of computed property's value is 'string', which is not assignable to type 'number'.".into()),
            ("src/Other.vue".into(),Some(2322),"1:31:error Type 'string' is not assignable to type 'number'.".into()),
        ]);
        std::fs::write(
            root.join("src/App.vue"),
            app.replace("class.missing", "class.length")
                .replace("v-model:[key]=\"class\"", "v-model:[key]=\"class.length\""),
        )
        .unwrap();
        std::fs::write(root.join("src/Other.vue"), other.replace("'wrong'", "1")).unwrap();
        assert_eq!(snapshot_project_diagnostics(&root).unwrap(), []);
        std::fs::remove_dir_all(root).unwrap();
    }
}

#[test]
fn computed_reserved_keyword_inference_reaches_parent_slot_consumer() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let child = r#"<script setup lang="ts">
defineProps<{class:string}>()
const key = 'label' as const
</script>
<template><slot :[key]="(class)" /></template>"#;
    let parent = r#"<script setup lang="ts">
import Child from './Child.vue'
</script>
<template><Child class="ok" v-slot="{ label }">{{ label.toUpperCase() }} {{ label.missing }}</Child></template>"#;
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
            "computed-keyword-inference-consumer",
            &[
                ("tsconfig.json", CONFIG),
                ("src/Child.vue", &child),
                ("src/Parent.vue", &parent),
            ],
        );
        let diagnostics = snapshot_project_diagnostics(&root).unwrap();
        assert_eq!(
            diagnostics,
            [(
                "src/Parent.vue".into(),
                Some(2339),
                "4:83:error Property 'missing' does not exist on type 'string'.".into()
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
