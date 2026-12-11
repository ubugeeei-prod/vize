//! Only a projection under the SDK's virtual module reads Vue's public attrs and
//! template context from the SDK globals; every other mode declares its own.

use std::path::Path;

use crate::batch::{
    ContentMapperTransformOptions, generate_vue_content_mapper_transform_with_options,
};

const SOURCE: &str = r#"<script setup lang="ts">
import Child from "./Child.vue";
const label = "a";
</script>
<template><Child :title="label" />{{ $attrs }}</template>
"#;

const VUE_TYPE_ALIASES: &[&str] = &[
    "type __Ctx = ",
    "type $VueVNodeProps = ",
    "type $VueAllowedComponentProps = ",
    "type $VueComponentCustomProps = ",
    "type $PublicComponentAttrs = ",
];

fn declared(options: ContentMapperTransformOptions) -> Vec<usize> {
    let text = generate_vue_content_mapper_transform_with_options(
        Path::new("src/App.vue"),
        SOURCE,
        options,
    )
    .unwrap()
    .text;
    VUE_TYPE_ALIASES
        .iter()
        .map(|alias| text.matches(alias).count())
        .collect()
}

#[test]
fn only_sdk_shared_projections_read_vue_types_from_the_sdk() {
    let core = ContentMapperTransformOptions::default()
        .with_external_component_attrs_module(true)
        .with_external_component_type_helpers(true);
    assert_eq!(
        declared(core.with_shared_virtual_module(true)),
        [0, 0, 0, 0, 0]
    );
    assert_eq!(declared(core), [1, 1, 1, 1, 1]);
    let attributes = ContentMapperTransformOptions::default()
        .with_external_component_attrs_module(true)
        .with_shared_virtual_module(true);
    assert_eq!(declared(attributes), [1, 1, 1, 1, 1]);
}
