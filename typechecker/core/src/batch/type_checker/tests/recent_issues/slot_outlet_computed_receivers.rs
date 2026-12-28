//! Computed payloads keep inherited receiver roles and isolate invalid trivia.
use super::super::{
    BatchTypeChecker, relative_path, resolve_test_tsgo_binary, snapshot_project_diagnostics,
};
use super::real_vue::create_project_case;
use crate::batch::{BatchTypeCheckerOptions, TypeChecker};
use vize_shared_lib::{String, cstr};

const CONFIG: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/typechecker/slot-outlet-computed-payloads/tsconfig.json.txt"
));
const OPTIONS_CONFIG: &str = r#"{"compilerOptions":{"strict":true,"target":"ES2022","module":"ESNext","moduleResolution":"bundler","skipLibCheck":true,"noEmit":true},"vueCompilerOptions":{"strictTemplates":true},"include":["src/**/*"]}"#;
const SHARED: &str = r#"import { defineComponent } from 'vue'
export const shared = defineComponent({
  data() { return { currentDevice: 'pc' } },
  methods: {
    greet(this: { currentDevice: string }, name: string): string { return name },
    wrongThis(this: number): string { return 'x' },
    key(this: { currentDevice: string }): 'label' { return 'label' },
  },
})"#;

fn options_diagnostics(root: &std::path::Path) -> Vec<(String, Option<u32>, String)> {
    let native = resolve_test_tsgo_binary().unwrap();
    let mut checker = BatchTypeChecker::with_options_and_corsa_path(
        root,
        BatchTypeCheckerOptions::default(),
        Some(&native),
    )
    .unwrap();
    checker.enable_options_api();
    checker.scan_project().unwrap();
    let mut rows: Vec<_> = checker
        .check_project()
        .unwrap()
        .diagnostics
        .into_iter()
        .map(|diagnostic| {
            (
                relative_path(root, &diagnostic.file),
                diagnostic.code,
                cstr!(
                    "{}:{}:error {}",
                    diagnostic.line + 1,
                    diagnostic.column + 1,
                    diagnostic.message
                ),
            )
        })
        .collect();
    rows.sort();
    rows
}

#[test]
fn computed_inherited_method_receiver_keeps_contextual_and_argument_diagnostics() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let other = "<script setup lang=\"ts\">const bad: number = 'wrong'</script>";
    for inheritance in ["mixins: [shared]", "extends: shared"] {
        let app = format!(
            r#"<template>
  <slot :['label']="greet('x')" />
  <slot :['label']="greet(1)" />
  <slot :['label']="greet?.('x')" />
  <slot :['label']="greet('x') // comment" />
  <slot :['label']="((greet: (s: number) => number) => greet(1))((s) => s)" />
  <slot :[key()]="greet('x')" />
</template>
<script lang="ts">
import {{ defineComponent }} from 'vue'
import {{ shared }} from './shared'
export default defineComponent({{ {inheritance} }})
</script>"#
        );
        let root = create_project_case(
            "computed-inherited-receiver",
            &[
                ("tsconfig.json", OPTIONS_CONFIG),
                ("src/App.vue", &app),
                ("src/shared.ts", SHARED),
                ("src/Other.vue", other),
            ],
        );
        let diagnostics = options_diagnostics(&root);
        assert_eq!(diagnostics, [
            ("src/App.vue".into(), Some(2345), "3:27:error Argument of type 'number' is not assignable to parameter of type 'string'.".into()),
            ("src/Other.vue".into(), Some(2322), "1:31:error Type 'string' is not assignable to type 'number'.".into()),
        ]);
        // A genuine invalid inherited receiver must still be rejected at the
        // authored method name; the generated prefix is diagnostic-only.
        std::fs::write(
            root.join("src/App.vue"),
            app.replace(
                "<slot :['label']=\"greet(1)\" />",
                "<slot :['label']=\"wrongThis()\" />",
            ),
        )
        .unwrap();
        let mut wrong = options_diagnostics(&root);
        // The instance type's full generic printing varies by native TS
        // version; preserve exact location, code and required receiver type.
        for (_, code, message) in &mut wrong {
            if *code == Some(2684)
                && let Some(rest) = message.strip_prefix("3:21:error The 'this' context of type '")
                && rest.starts_with("CreateComponentPublicInstance")
                && rest.ends_with("' is not assignable to method's 'this' of type 'number'.")
            {
                *message = "3:21:error The 'this' context of type '<authored instance>' is not assignable to method's 'this' of type 'number'.".into();
            }
        }
        assert_eq!(wrong, [
            ("src/App.vue".into(), Some(2684), "3:21:error The 'this' context of type '<authored instance>' is not assignable to method's 'this' of type 'number'.".into()),
            ("src/Other.vue".into(), Some(2322), "1:31:error Type 'string' is not assignable to type 'number'.".into()),
        ]);
        std::fs::write(
            root.join("src/App.vue"),
            app.replace(
                "<slot :['label']=\"greet(1)\" />",
                "<slot :['label']=\"greet('x')\" />",
            ),
        )
        .unwrap();
        std::fs::write(root.join("src/Other.vue"), other.replace("'wrong'", "1")).unwrap();
        assert_eq!(options_diagnostics(&root), []);
        std::fs::remove_dir_all(root).unwrap();
    }
}

#[test]
fn computed_unterminated_block_comment_keeps_other_semantic_diagnostics() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let child = "<script setup lang=\"ts\">defineProps<{label:string}>()</script>";
    let other = "<script setup lang=\"ts\">const bad: number = 'wrong'</script>";
    let script = r#"<script setup lang="ts">
import Child from './Child.vue'
const key = 'label' as const
const state = { label: 'ok' }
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
                "{script}<template>\n  <{tag} {directive}[key]=\"state.label /* unfinished\" />\n  <{tag} {directive}[key]=\"state.missing\" />\n  <{tag} {directive}[key]=\"'/* unfinished'\" />\n  <{tag} {directive}[key]=\"(/[/][*]/ as RegExp).source\" />\n</template>"
            );
            let root = create_project_case(
                "computed-unfinished-block",
                &[
                    ("tsconfig.json", CONFIG),
                    ("src/App.vue", &app),
                    ("src/Child.vue", child),
                    ("src/Other.vue", other),
                ],
            );
            let diagnostics = snapshot_project_diagnostics(&root).unwrap();
            let column = if tag == "slot" { 23 } else { 31 };
            assert_eq!(diagnostics, [
                ("src/App.vue".into(), Some(2339), format!("9:{column}:error Property 'missing' does not exist on type '{{ label: string; }}'.").into()),
                ("src/Other.vue".into(), Some(2322), "1:31:error Type 'string' is not assignable to type 'number'.".into()),
            ]);
            std::fs::write(
                root.join("src/App.vue"),
                app.replace("/* unfinished\" />", "/* closed */\" />")
                    .replace("state.missing", "state.label"),
            )
            .unwrap();
            std::fs::write(root.join("src/Other.vue"), other.replace("'wrong'", "1")).unwrap();
            assert_eq!(snapshot_project_diagnostics(&root).unwrap(), []);
            std::fs::remove_dir_all(root).unwrap();
        }
    }
}
