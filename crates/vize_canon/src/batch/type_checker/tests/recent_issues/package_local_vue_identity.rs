//! The shared batch preamble is anchored at the root tsconfig, while generated
//! SFC modules retain their package-relative paths. Vue-dependent helpers must
//! therefore stay in each generated module so nested packages use their own
//! `ComponentCustomProps` augmentation and nominal `Ref` identity.

mod authored_attrs;

use super::super::{
    create_project_case_without_node_modules, resolve_test_tsgo_binary,
    snapshot_project_diagnostics, write_test_vue_stub,
};
use crate::batch::runtime_deps::VUE_RUNTIME_DOM_STUB_TYPES;

#[test]
fn package_local_vue_public_attrs_and_exposed_refs_keep_the_app_identity() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }

    let project_root = create_project_case_without_node_modules(
        "package-local-vue-helper-identity",
        &[
            (
                "packages/app/src/Child.vue",
                r#"<script setup lang="ts">
import { ref } from 'vue'

const count = ref(1)
defineExpose({ count })
</script>

<template><span>{{ count }}</span></template>
"#,
            ),
            (
                "packages/app/src/Parent.vue",
                r#"<script setup lang="ts">
import Child from './Child.vue'
</script>

<template><Child app-only="accepted" /></template>
"#,
            ),
            (
                "packages/app/src/consumer.ts",
                r#"import Child from './Child.vue'

declare const child: InstanceType<typeof Child>
const count: number = child.count
void count
"#,
            ),
        ],
    );

    let root_modules = project_root.join("node_modules");
    let app_modules = project_root.join("packages/app/node_modules");
    write_test_vue_stub(&root_modules).unwrap();
    write_test_vue_stub(&app_modules).unwrap();

    std::fs::write(
        root_modules.join("vue/package.json"),
        r#"{"name":"vue","version":"3.4.0-root","types":"index.d.ts"}"#,
    )
    .unwrap();
    std::fs::write(
        app_modules.join("vue/package.json"),
        r#"{"name":"vue","version":"3.5.0-app","types":"index.d.ts"}"#,
    )
    .unwrap();
    std::fs::write(
        app_modules.join("@vue/runtime-core/index.d.ts"),
        "export interface ComponentCustomProps { appOnly?: string }\n",
    )
    .unwrap();
    std::fs::write(
        project_root.join("tsconfig.json"),
        r#"{
  "compilerOptions": {
    "strict": true,
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "noEmit": true,
    "skipLibCheck": false
  },
  "vueCompilerOptions": { "strictTemplates": true },
  "include": ["packages/app/src/**/*"]
}"#,
    )
    .unwrap();

    let snapshot = snapshot_project_diagnostics(&project_root);
    let _ = std::fs::remove_dir_all(&project_root);
    let Some(snapshot) = snapshot else {
        return;
    };

    assert!(
        snapshot.is_empty(),
        "package-local Vue attrs and exposed Ref identity must survive batch checking: {snapshot:#?}"
    );
}

/// A second runtime-dom can augment public attrs through a shared runtime-core
/// while native elements still resolve to the app's own runtime-dom. Canonical
/// class/style must use the native table without erasing other public attrs or
/// suppressing authored values, local accessors, and setup bindings.
#[test]
fn native_attrs_keep_local_class_style_and_authored_negative_controls() {
    assert!(
        std::env::var_os("VIZE_TEST_REQUIRE_TSGO").is_none()
            || std::env::var_os("VIZE_TEST_DISABLE_TSGO").is_none(),
        "required native control cannot be disabled"
    );
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let root = create_project_case_without_node_modules(
        "package-local-native-attrs-14279",
        &[
            (
                "src/macros.d.ts",
                "declare function defineOptions(options: { inheritAttrs?: boolean }): void;",
            ),
            (
                "src/Bare.vue",
                include_str!(
                    "../../../../../../../tests/_fixtures/differential/typechecker/package-local-native-attrs-14279/Box.vue.txt"
                ),
            ),
            (
                "src/Alias.vue",
                r#"<script setup lang="ts">
import { useAttrs as attrsOf } from 'vue'
const attrs = attrsOf()
const owner: boolean | undefined = attrs.owner
const style: string | undefined = attrs.style
const klass: string | undefined = attrs.class
</script><template><div v-bind="attrs">{{ owner }}{{ style }}{{ klass }}</div></template>"#,
            ),
            (
                "src/Namespace.vue",
                r#"<script setup lang="ts">
import * as Vue from 'vue'
const attrs = Vue.useAttrs()
</script><template><svg v-bind="attrs" /></template>"#,
            ),
            (
                "src/BadNative.vue",
                r#"<template><div :style="123" /></template>"#,
            ),
            (
                "src/BadSpread.vue",
                r#"<script setup lang="ts">const attrs = { style: 123 }</script>
<template><div v-bind="attrs" /></template>"#,
            ),
            (
                "src/ShadowedAttrs.vue",
                r#"<script setup lang="ts">const $attrs = { style: 123 }</script>
<template><div v-bind="$attrs" /></template>"#,
            ),
            (
                "src/LocalAccessor.vue",
                r#"<script setup lang="ts">
const useAttrs = () => ({ style: 123 })
const attrs = useAttrs()
</script><template><div v-bind="attrs" /></template>"#,
            ),
            (
                "src/ShadowedAccessor.vue",
                r#"<script setup lang="ts">
import { useAttrs } from 'vue'
const publicAttrs = useAttrs()
function readLocal(useAttrs: () => { style: number }) { return useAttrs() }
const attrs = readLocal(() => ({ style: 123 }))
</script><template><div v-bind="attrs">{{ publicAttrs.owner }}</div></template>"#,
            ),
            (
                "src/ShadowedNamespace.vue",
                r#"<script setup lang="ts">
import * as Vue from 'vue'
const publicAttrs = Vue.useAttrs()
function readLocal(Vue: { useAttrs: () => { style: number } }) { return Vue.useAttrs() }
const attrs = readLocal({ useAttrs: () => ({ style: 123 }) })
</script><template><div v-bind="attrs">{{ publicAttrs.owner }}</div></template>"#,
            ),
            (
                "src/BadPublicAttr.vue",
                r#"<script setup lang="ts">
import { useAttrs } from 'vue'
const attrs = useAttrs()
const owner: string | undefined = attrs.owner
</script><template><div>{{ owner }}</div></template>"#,
            ),
        ],
    );
    let modules = root.join("node_modules");
    write_test_vue_stub(&modules).unwrap();
    let types = VUE_RUNTIME_DOM_STUB_TYPES
        .replace(
            "$attrs: { [key: string]: unknown };",
            "$attrs: { [key: string]: unknown; class?: { foreignClass: true }; style?: { foreignStyle: true }; owner?: boolean };",
        )
        .replace(
            "export type NativeElements = Record<string, Record<string, unknown>>;",
            "export interface NativeElements { div: { class?: string; style?: string }; svg: { class?: string; style?: string }; }",
        );
    let types = format!(
        "{types}\nexport declare function useAttrs(): ComponentPublicInstance['$attrs'];\n"
    );
    std::fs::write(modules.join("@vue/runtime-dom/index.d.ts"), types).unwrap();
    let diagnostics = snapshot_project_diagnostics(&root).expect("check local native attrs");
    let _ = std::fs::remove_dir_all(&root);
    let actual: Vec<_> = diagnostics
        .iter()
        .map(|(file, code, _)| (file.as_str(), *code))
        .collect();
    assert_eq!(
        actual,
        vec![
            ("src/BadNative.vue", Some(2322)),
            ("src/BadPublicAttr.vue", Some(2322)),
            ("src/BadSpread.vue", Some(2322)),
            ("src/LocalAccessor.vue", Some(2322)),
            ("src/ShadowedAccessor.vue", Some(2322)),
            ("src/ShadowedAttrs.vue", Some(2322)),
            ("src/ShadowedNamespace.vue", Some(2322)),
        ],
        "valid attrs must pass while every authored negative control survives: {diagnostics:#?}"
    );
}

/// Normalization needs a concrete modern native table. Vue 2 and missing
/// tables keep the original accessor's public properties and diagnostics.
#[test]
fn native_attrs_preserve_public_types_without_a_modern_native_table() {
    assert!(
        std::env::var_os("VIZE_TEST_REQUIRE_TSGO").is_none()
            || std::env::var_os("VIZE_TEST_DISABLE_TSGO").is_none(),
        "required native control cannot be disabled"
    );
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    for (name, native, legacy) in [
        ("absent", "", false),
        (
            "unknown",
            "export type NativeElements = Record<string, Record<string, unknown>>;",
            false,
        ),
        ("unchecked", "export type NativeElements = any;", false),
        (
            "legacy",
            "export interface NativeElements { div: { class?: string; style?: string }; }",
            true,
        ),
    ] {
        let root = create_project_case_without_node_modules(
            name,
            &[
                (
                    "src/Valid.vue",
                    r#"<script setup lang="ts">
import { useAttrs } from 'vue'
const attrs = useAttrs()
const style: { foreignStyle: true } | undefined = attrs.style
const owner: boolean | undefined = attrs.owner
</script><template><div>{{ style }}{{ owner }}</div></template>"#,
                ),
                (
                    "src/Invalid.vue",
                    r#"<script setup lang="ts">
import { useAttrs } from 'vue'
const attrs = useAttrs()
const style: string | undefined = attrs.style
const owner: string | undefined = attrs.owner
</script><template><div>{{ style }}{{ owner }}</div></template>"#,
                ),
            ],
        );
        let modules = root.join("node_modules");
        write_test_vue_stub(&modules).unwrap();
        let types = VUE_RUNTIME_DOM_STUB_TYPES
            .replace("$attrs: { [key: string]: unknown };", "$attrs: { [key: string]: unknown; class?: { foreignClass: true }; style?: { foreignStyle: true }; owner?: boolean };")
            .replace("export type NativeElements = Record<string, Record<string, unknown>>;", native);
        std::fs::write(
            modules.join("@vue/runtime-dom/index.d.ts"),
            format!(
                "{types}\nexport declare function useAttrs(): ComponentPublicInstance['$attrs'];\n"
            ),
        )
        .unwrap();
        let mut checker = crate::batch::BatchTypeChecker::new(&root).expect("native checker");
        if legacy {
            checker.enable_legacy_vue2();
        }
        use crate::batch::TypeChecker;
        checker.scan_project().expect("scan fallback control");
        let result = checker.check_project().expect("check fallback control");
        super::super::compatibility_capture::retain(
            &root,
            "native-attrs-fallback",
            &serde_json::json!({"case":name,"diagnostics":result.diagnostics.iter().map(|d| serde_json::json!({"file":d.file,"line":d.line,"column":d.column,"message":d.message,"code":d.code})).collect::<Vec<_>>()}),
        );
        let actual: Vec<_> = result
            .diagnostics
            .iter()
            .map(|d| (super::super::relative_path(&root, &d.file), d.code))
            .collect();
        assert_eq!(
            actual,
            vec![
                ("src/Invalid.vue".into(), Some(2322)),
                ("src/Invalid.vue".into(), Some(2322))
            ],
            "{name}: {:#?}",
            result.diagnostics
        );
        assert!(
            !result.success,
            "invalid fallback controls must fail: {name}"
        );
        drop(checker);
        std::fs::remove_dir_all(&root).unwrap();
    }
}

/// Local class/style correction must not enable native-root attrs inference.
#[test]
fn native_attrs_inference_requires_both_existing_opt_ins() {
    assert!(
        std::env::var_os("VIZE_TEST_REQUIRE_TSGO").is_none()
            || std::env::var_os("VIZE_TEST_DISABLE_TSGO").is_none(),
        "required native control cannot be disabled"
    );
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    for infer in [false, true] {
        for fallthrough in [false, true] {
            let root = create_project_case_without_node_modules(
                "native-attrs-inference-opt-ins",
                &[(
                    "src/App.vue",
                    r#"<script setup lang="ts">
import { useAttrs } from 'vue'
const attrs = useAttrs()
const id: string | undefined = attrs.id
</script><template><div>{{ id }}</div></template>"#,
                )],
            );
            let modules = root.join("node_modules");
            write_test_vue_stub(&modules).unwrap();
            let types = VUE_RUNTIME_DOM_STUB_TYPES.replace(
                "export type NativeElements = Record<string, Record<string, unknown>>;",
                "export interface NativeElements { div: { class?: string; style?: string; id?: string }; }",
            );
            std::fs::write(modules.join("@vue/runtime-dom/index.d.ts"), format!("{types}\nexport declare function useAttrs(): ComponentPublicInstance['$attrs'];\n")).unwrap();
            std::fs::write(root.join("tsconfig.json"), format!(r#"{{"compilerOptions":{{"strict":true,"target":"ES2022","module":"ESNext","moduleResolution":"bundler","noEmit":true}},"vueCompilerOptions":{{"strictTemplates":true,"inferTemplateDollarAttrs":{infer},"fallthroughAttributes":{fallthrough}}},"include":["src/**/*"]}}"#)).unwrap();
            let diagnostics =
                snapshot_project_diagnostics(&root).expect("native attrs opt-in controls");
            let actual: Vec<_> = diagnostics
                .iter()
                .map(|(file, code, _)| (file.as_str(), *code))
                .collect();
            let expected = if infer && fallthrough {
                Vec::new()
            } else {
                vec![("src/App.vue", Some(2322))]
            };
            assert_eq!(
                actual, expected,
                "infer={infer}, fallthrough={fallthrough}: {diagnostics:#?}"
            );
            std::fs::remove_dir_all(&root).unwrap();
        }
    }
}
