#![expect(clippy::disallowed_macros, reason = "fixtures use std strings")]
use std::fs;

use crate::virtual_ts::VirtualTsOptions;

use super::unique_case_dir;

#[test]
fn inline_null_runtime_prop_retains_any_without_expression_type_query() {
    let original = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/differential/typechecker/runtime-null-prop-11252/Box.vue.txt"
    ));
    for source in [original.to_owned(), original.replace(" lang=\"ts\"", "")] {
        let path = std::path::Path::new("Box.vue");
        let transform =
            vize_content_mapper_typechecker::generate_vue_content_mapper_transform(path, &source)
                .unwrap();
        super::assert_ts_parses(&transform.text);
        let props = transform.text.split_once("export type Props = ").unwrap().1;
        let props = props.split_once("\n};").unwrap().0;
        assert_eq!(props, "{\n  \"as\"?: any;");
    }
}

#[test]
fn inline_runtime_props_keep_typed_assertions_and_named_spreads() {
    let source = r#"<script setup lang="ts">
import type { PropType } from 'vue';
const shared = { title: { type: String, required: true } } as const;
defineProps({
  ...shared,
  as: { type: null, required: false },
  count: { type: Number, required: true },
  mode: { type: String as PropType<'a' | 'b'>, required: true },
  flag: Boolean,
});
</script>
<template><div /></template>
"#;
    let transform = vize_content_mapper_typechecker::generate_vue_content_mapper_transform(
        std::path::Path::new("Typed.vue"),
        source,
    )
    .unwrap();
    super::assert_ts_parses(&transform.text);
    let props = transform.text.split_once("export type Props = ").unwrap().1;
    let props = props.split_once("\n};").unwrap().0;
    assert_eq!(
        props,
        "{\n  \"title\": string;\n  \"as\"?: any;\n  \"count\": number;\n  \"mode\": 'a' | 'b';\n  \"flag\"?: boolean;"
    );
}

#[test]
fn document_generator_exposes_with_defaults_props_to_template_scope() {
    let case_dir = unique_case_dir("with-defaults-template-props");
    let _ = fs::remove_dir_all(&case_dir);
    fs::create_dir_all(&case_dir).unwrap();
    let vue_path = case_dir.join("AfsSnackbar.vue");
    let vue_content = r#"<script setup lang="ts">
interface Props {
  isOpened: boolean
  title: string
  timeout?: number
  interaction?:
    | { text: string; to: string; event?: never }
    | { text: string; event: () => void; to?: never }
}

const props = withDefaults(defineProps<Props>(), {
  timeout: 4000
})

void props
</script>

<template>
  <AfsButton v-if="interaction?.to" :to="interaction.to">
    {{ title }} {{ interaction.text }}
  </AfsButton>
  <span v-if="isOpened">{{ title }}</span>
</template>
"#;

    let rewriter = super::super::super::import_rewriter::ImportRewriter::new();
    let virtual_ts = super::super::generate_vue_document_virtual_ts(
        &vue_path,
        vue_content,
        &VirtualTsOptions::default(),
        &rewriter,
        true,
    )
    .unwrap()
    .pre_rewrite_code;

    for prop in ["isOpened", "title", "interaction"] {
        assert!(
            virtual_ts.contains(&format!(r#"const {prop} = props["{prop}"]"#)),
            "top-level prop `{prop}` must be emitted for template scope:\n{virtual_ts}"
        );
    }
    for member in ["to", "event", "text"] {
        assert!(
            !virtual_ts.contains(&format!(r#"const {member} = props["{member}"]"#)),
            "union member `{member}` must not be emitted as a top-level prop:\n{virtual_ts}"
        );
    }

    let _ = fs::remove_dir_all(&case_dir);
}

#[test]
fn legacy_document_generator_exposes_inline_define_props_to_template_scope() {
    let case_dir = unique_case_dir("legacy-inline-template-props");
    let _ = fs::remove_dir_all(&case_dir);
    fs::create_dir_all(&case_dir).unwrap();
    let vue_path = case_dir.join("DialogHost.vue");
    let vue_content = r#"<script setup lang="ts">
type TargetStudent = { id: number; username: string; name: string };

const props = withDefaults(defineProps<{
  targetStudent?: TargetStudent | null
}>(), {
  targetStudent: null,
})

void props
</script>

<template>
  <PlainDialog :is-opened="targetStudent !== null">
    {{ targetStudent?.username ?? '--' }}
  </PlainDialog>
</template>
"#;

    let rewriter = super::super::super::import_rewriter::ImportRewriter::new();
    let virtual_ts = super::super::generate_vue_document_virtual_ts_with_options(
        &vue_path,
        vue_content,
        &VirtualTsOptions::default(),
        &rewriter,
        true,
        super::super::VueDocumentVirtualTsOptions {
            legacy_vue2: true,
            options_api: false,
            ..Default::default()
        },
    )
    .unwrap()
    .pre_rewrite_code;

    assert!(
        virtual_ts.contains(
            r#"const targetStudent = props["targetStudent"] as Exclude<__WithDefaultsResult<Props, Pick<Props, Extract<"targetStudent", keyof Props>>, $BooleanKey<Props>>["targetStudent"], undefined>;"#
        ),
        "legacy Vue2 template scope must expose inline defineProps keys:\n{virtual_ts}"
    );

    let _ = fs::remove_dir_all(&case_dir);
}

#[test]
fn document_generator_preserves_component_event_symbol_links_on_request() {
    let case_dir = unique_case_dir("event-navigation");
    let _ = fs::remove_dir_all(&case_dir);
    fs::create_dir_all(&case_dir).unwrap();
    let vue_path = case_dir.join("Parent.vue");
    let vue_content = r#"<script setup lang="ts">
import Child from "./Child.vue";
</script>
<template><Child @save-item="() => undefined" /></template>
"#;
    let rewriter = super::super::super::import_rewriter::ImportRewriter::new();
    let virtual_ts = super::super::generate_vue_document_virtual_ts_with_options(
        &vue_path,
        vue_content,
        &VirtualTsOptions::default(),
        &rewriter,
        false,
        super::super::VueDocumentVirtualTsOptions {
            preserve_event_navigation: true,
            ..Default::default()
        },
    )
    .unwrap()
    .pre_rewrite_code;

    assert!(virtual_ts.contains("type __vize_events_resolver_0 = typeof Child"));
    assert!(virtual_ts.contains("const __vize_kebab_events_nav_0: typeof __vize_events_resolved_0 & Record<string, unknown> = __vize_events_resolved_0;"));
    assert!(virtual_ts.contains("void __vize_kebab_events_nav_0.saveItem;"));

    let _ = fs::remove_dir_all(&case_dir);
}
