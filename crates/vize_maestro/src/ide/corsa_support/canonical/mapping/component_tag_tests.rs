//! Producer tag anchors cannot shadow native queries in authored `:is` values.

use crate::ide::DiagnosticService;
use serde::Deserialize;
use std::ops::Range;
use tower_lsp::lsp_types::Url;
use vize_l0::{String, cstr};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Case {
    name: String,
    script: String,
    template: String,
    template_offset: usize,
    tag_range: Range<usize>,
    query: Option<Query>,
    #[serde(default)]
    opaque: bool,
    /// A named `:is` expression owns the binding, so the tag keeps only its
    /// props and slot anchors and never a navigation read.
    #[serde(default)]
    expression_owned: bool,
    /// Authored `</component>` span that an expression-owned wrapper must
    /// leave unmapped.
    closing_tag_range: Option<Range<usize>>,
}

#[derive(Deserialize)]
struct Query {
    offset: usize,
    token: String,
}

#[test]
fn component_tag_anchors_preserve_their_complete_authored_ranges_and_native_value_queries() {
    let cases: Vec<Case> = serde_json::from_str(include_str!(
        "../../../../../../../tests/_fixtures/differential/lsp/component-tag-source-ranges/cases.json"
    ))
    .unwrap();
    for case in cases {
        let prefix = cstr!(
            "<script setup lang=\"ts\">\n{}\n</script>\n<template>",
            case.script
        );
        assert!(prefix.len() <= case.template_offset);
        let source = cstr!(
            "{prefix}{}{}</template>",
            " ".repeat(case.template_offset - prefix.len()),
            case.template
        );
        let uri = Url::parse("file:///workspace/Component.vue").unwrap();
        let result = DiagnosticService::generate_virtual_ts(&uri, &source, false, false)
            .expect("actual native projection");
        let tag_rows = result
            .source_mappings
            .iter()
            .filter(|row| row.src_range.start == case.tag_range.start)
            .collect::<Vec<_>>();
        if case.opaque {
            assert!(tag_rows.is_empty(), "{} is authored opaque text", case.name);
            assert!(!result.code.contains("__vize_dynamic_is_0"));
            continue;
        }
        // Props and required slots are diagnostics on the whole tag. Only
        // ordinary tags and synthesized expressions have a tag navigation read.
        let generated = tag_rows
            .iter()
            .map(|row| {
                result
                    .code
                    .get(row.gen_range.clone())
                    .expect("generated anchor")
            })
            .collect::<Vec<_>>();
        assert_eq!(
            generated.len(),
            if case.expression_owned { 2 } else { 3 },
            "{}: {generated:?}",
            case.name
        );
        assert!(
            generated.contains(&"{"),
            "{} missing props anchor",
            case.name
        );
        assert!(
            generated
                .iter()
                .any(|text| text.contains("$RequiredSlots<")),
            "{} missing slot anchor",
            case.name
        );
        if !case.expression_owned {
            let tag = source.get(case.tag_range.clone()).expect("authored tag");
            assert!(
                generated.iter().any(|text| if tag == "component" {
                    text.starts_with("__vize_dynamic_is_")
                } else {
                    *text == tag
                }),
                "{} missing navigation anchor",
                case.name
            );
        }
        for row in tag_rows {
            assert_eq!(row.src_range, case.tag_range, "{}: {row:?}", case.name);
        }
        if let Some(closing) = &case.closing_tag_range {
            assert_eq!(
                source.get(closing.clone()),
                Some("</component>"),
                "{}",
                case.name
            );
            let closing_rows = result
                .source_mappings
                .iter()
                .filter(|row| {
                    row.src_range.start < closing.end && closing.start < row.src_range.end
                })
                .map(|row| {
                    result
                        .code
                        .get(row.gen_range.clone())
                        .expect("generated anchor")
                })
                .collect::<Vec<_>>();
            assert!(
                closing_rows.is_empty(),
                "{} closing wrapper tag must stay unmapped: {closing_rows:?}",
                case.name
            );
        }
        if let Some(query) = case.query {
            assert_eq!(
                source.get(query.offset..query.offset + query.token.len()),
                Some(query.token.as_str()),
                "{} authored query remains at its original first byte",
                case.name
            );
            let generated = super::source_offset_to_virtual_generated_offset(&result, query.offset)
                .expect("native value query");
            assert_eq!(
                result.code.get(generated..generated + query.token.len()),
                Some(query.token.as_str()),
                "{} native query must address the copied expression",
                case.name
            );
        }
    }
}
