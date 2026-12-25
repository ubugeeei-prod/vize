//! Required slot payloads must retain an owner beside their mapped members.

use std::path::Path;

use super::{ContentMapperSpanKind, generate_vue_content_mapper_transform};
use crate::batch::ContentMapperSpan;

#[test]
fn payload_opening_braces_keep_their_tag_owner_beside_attribute_mappings() {
    for attributes in [":item=\"item\"", "v-bind=\"{ item }\"", ":key=\"item\""] {
        let source = vize_shared_lib::cstr!(
            "<script setup lang=\"ts\">\ndefineSlots<{{ default(props: {{ item: number; index: number }}): unknown }}>()\nconst item = 1\n</script>\n<template><slot {attributes} /></template>\n"
        );
        let result = generate_vue_content_mapper_transform(Path::new("Outlet.vue"), &source)
            .expect("slot outlet transform");
        let call = result
            .text
            .find("__vizeSlotOutlet((undefined as unknown as Slots & Record<string, unknown>)[\"default\"])(")
            .expect("checked slot payload");
        let opening = call
            + result
                .text
                .get(call..)
                .expect("call suffix")
                .find('{')
                .expect("payload opening brace");
        let tag = source.find("<slot ").expect("authored outlet") + 1;
        let at_opening: Vec<_> = result
            .mappings
            .iter()
            .filter(|span| (span.0[0]..span.0[0] + span.0[1]).contains(&opening))
            .copied()
            .collect();
        assert_eq!(
            at_opening,
            [ContentMapperSpan([
                opening,
                1,
                tag,
                4,
                ContentMapperSpanKind::Atom as usize,
                super::span_features::CONTENT_MAPPER_SPAN_FEATURES_ATOM,
            ])],
            "the diagnostic anchor survives normalization: {attributes}"
        );
        let ignored: Vec<_> = result
            .diagnostic_directives
            .iter()
            .flat_map(|table| &table.directives)
            .filter(|directive| {
                let [_, _, start, end, policy, _] = directive.0;
                policy == 0 && (start..end).contains(&opening)
            })
            .collect();
        assert_eq!(ignored.len(), 0, "the payload diagnostic is authored");
    }
}
