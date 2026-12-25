use super::super::temp_compile_project_dir;
use crate::types::{ScriptCompileOptions, SfcCompileOptions, TemplateCompileOptions};
use crate::{SfcParseOptions, compile_sfc, parse_sfc};
use std::fs;
use vize_carton::ToCompactString;

#[test]
fn imported_type_props_destructure_declares_runtime_props() {
    let project = temp_compile_project_dir("imported-type-props-destructure");
    fs::create_dir_all(&project).unwrap();
    fs::write(
        project.join("timetable.ts"),
        r#"export interface TimetableCell {
  type: string
  title: string
  speakers?: string[]
}"#,
    )
    .unwrap();
    let source = r#"<script setup lang="ts">
import type { TimetableCell } from "./timetable"

const { type, title, speakers } = defineProps<TimetableCell>()
</script>

<template>
  <div :class="type">
    <h2>{{ title }}</h2>
    <span v-if="speakers">{{ speakers.length }}</span>
  </div>
</template>"#;

    let descriptor = parse_sfc(source, SfcParseOptions::default()).expect("Failed to parse SFC");
    let opts = SfcCompileOptions {
        script: ScriptCompileOptions {
            id: Some(
                project
                    .join("Layout.vue")
                    .to_string_lossy()
                    .as_ref()
                    .to_compact_string(),
            ),
            is_ts: true,
            ..Default::default()
        },
        template: TemplateCompileOptions {
            is_ts: true,
            ..Default::default()
        },
        ..Default::default()
    };
    let result = compile_sfc(&descriptor, opts).expect("Failed to compile SFC");

    insta::with_settings!({ prepend_module_to_snapshot => false }, {
        insta::assert_snapshot!(
            "imported_type_props_destructure_declares_runtime_props",
            result.code.as_str()
        );
    });

    let _ = fs::remove_dir_all(project);
}

#[test]
fn imported_conditional_props_remain_owned_by_typescript() {
    let project = temp_compile_project_dir("imported-conditional-props");
    fs::create_dir_all(&project).unwrap();
    fs::write(
        project.join("handler.ts"),
        r#"type InferProps<T> = T extends { __output: infer R } ? R : never;
export type Props = InferProps<{ __output: { title: string; count: number } }>;
"#,
    )
    .unwrap();
    let source = r#"<script setup lang="ts">
import type { Props } from "./handler"
const props = defineProps<Props>()
</script>
<template>{{ props.title }} {{ props.count }}</template>"#;
    let descriptor = parse_sfc(source, SfcParseOptions::default()).expect("parse SFC");
    let result = compile_sfc(
        &descriptor,
        SfcCompileOptions {
            script: ScriptCompileOptions {
                id: Some(
                    project
                        .join("Page.vue")
                        .to_string_lossy()
                        .as_ref()
                        .to_compact_string(),
                ),
                is_ts: true,
                ..Default::default()
            },
            template: TemplateCompileOptions {
                is_ts: true,
                ..Default::default()
            },
            ..Default::default()
        },
    )
    .expect("conditional props stay valid TypeScript");

    insta::with_settings!({ prepend_module_to_snapshot => false }, {
        insta::assert_snapshot!(
            "imported_conditional_props_remain_owned_by_typescript",
            result.code.as_str()
        );
    });
    let _ = fs::remove_dir_all(project);
}

#[test]
fn callable_value_query_in_partial_base_has_no_named_props() {
    let project = temp_compile_project_dir("callable-value-query");
    let package = project.join("node_modules/floating-vue");
    fs::create_dir_all(&package).unwrap();
    fs::write(
        package.join("package.json"),
        r#"{"name":"floating-vue","types":"index.d.ts"}"#,
    )
    .unwrap();
    fs::write(
        package.join("index.d.ts"),
        r#"
export interface Popper { wrongNamespace: number }
export declare const Popper: () => { wrongReturnType: boolean }
export declare const Other: { enabled: boolean }
"#,
    )
    .unwrap();
    let source = r#"<script setup lang="ts">
import type { Popper as VTooltipType } from 'floating-vue'
export interface Props extends Partial<typeof VTooltipType> {
  content?: string
}
defineProps<Props>()
</script>
<template><span>{{ content }}</span></template>"#;
    let compile = |text: &str| {
        let descriptor = parse_sfc(text, SfcParseOptions::default()).unwrap();
        compile_sfc(
            &descriptor,
            SfcCompileOptions {
                script: ScriptCompileOptions {
                    id: Some(
                        project
                            .join("Tooltip.vue")
                            .to_string_lossy()
                            .as_ref()
                            .to_compact_string(),
                    ),
                    is_ts: true,
                    ..Default::default()
                },
                ..Default::default()
            },
        )
    };
    let result = compile(source).expect("resolved callable query");
    let heritage = " extends Partial<typeof VTooltipType>";
    let control = compile(&source.replace(heritage, "")).unwrap();
    assert_eq!(
        result.code,
        control.code.replace(
            "interface Props {",
            &format!("interface Props{heritage} {{")
        )
    );
    use crate::compile::targets_tests::{BUILDS, DOM_INLINE, SSR, assert_targets_alike};
    for build in BUILDS {
        assert_eq!(
            assert_targets_alike(
                &project.join("Tooltip.vue").to_string_lossy(),
                source,
                build,
                &[DOM_INLINE, SSR]
            ),
            2
        );
    }
    for name in ["Other", "Missing"] {
        let invalid = source.replace("Popper as", &format!("{name} as"));
        assert_eq!(
            compile(&invalid).unwrap_err().code.as_deref(),
            Some("V_SFC_TYPE_RESOLUTION")
        );
    }
    // The base-only marker must not change a callable prop's runtime type.
    let query = "handler: typeof VTooltipType";
    let member = source
        .replace(heritage, "")
        .replace("content?: string", &format!("content?: string\n  {query}"));
    assert_eq!(
        compile(&member).unwrap().code,
        compile(&member.replace(query, "handler: any"))
            .unwrap()
            .code
            .replace("handler: any", query)
    );
    let _ = fs::remove_dir_all(project);
}
