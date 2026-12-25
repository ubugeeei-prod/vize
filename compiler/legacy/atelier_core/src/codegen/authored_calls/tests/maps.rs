//! New gap maps retain old parameter points, multiline text and UTF-16 columns.

use super::{SOURCE, attach, body, context};
use crate::codegen::document::{Composing, EmitDocument};
use crate::codegen::tests::decode_mappings;
use crate::{ElementNode, ExpressionNode, SimpleExpressionNode, SourceLocation};
use std::cell::RefCell;
use vize_shared_lib::{Allocator, Box, Span, String};

fn position(text: &str, offset: usize) -> Option<(u32, u32)> {
    let before = text.get(..offset)?;
    Some((
        before.bytes().filter(|byte| *byte == b'\n').count() as u32,
        before.rsplit('\n').next()?.encode_utf16().count() as u32,
    ))
}

#[test]
fn verbatim_maps_preserve_callback_parameter_newlines_and_utf16_without_changing_span_links() {
    const PREFIX: &str = "rows.map(function owned(値) { // 😀\r\n return ";
    const SUFFIX: &str = ";\r\n})";
    const SOURCE: &str = "rows.map(function owned(値) { // 😀\r\n return <i/>;\r\n})";
    const GENERATED: &str =
        "rows.map(function owned(値) { // 😀\r\n return _createElementVNode(\"i\");\r\n})";
    let allocator = Allocator::new();
    for mapped in [false, true] {
        let element = Box::new_in(
            ElementNode::new(
                &allocator,
                "i",
                SourceLocation::new(PREFIX.len() as u32, (PREFIX.len() + 4) as u32),
            ),
            &&allocator,
        );
        let mut calls = super::AuthoredElementCalls::new(SOURCE);
        calls
            .attach(&element, Span::new(0, SOURCE.len() as u32))
            .expect("actual body");
        let mut ctx = context(calls, mapped);
        crate::codegen::element::generate_element(&mut ctx, &element);
        assert_eq!(ctx.code_as_str(), GENERATED);
        let links_before = ctx.out.links().to_vec();
        assert_eq!(links_before.len(), if mapped { 3 } else { 0 });
        assert_eq!(
            ctx.authored_calls
                .as_ref()
                .and_then(|state| state.gaps.as_ref())
                .map(Vec::len),
            mapped.then_some(2)
        );
        let map = ctx.source_map_with_authored_calls(SOURCE);
        assert_eq!(ctx.out.links(), links_before);
        assert_eq!(map.is_some(), mapped);
        if let Some(map) = map {
            let json: serde_json::Value = serde_json::from_str(&map).expect("complete map");
            assert_eq!(json["sourcesContent"], serde_json::json!([SOURCE]));
            assert_eq!(json["names"], serde_json::json!([]));
            let actual: Vec<_> = decode_mappings(json["mappings"].as_str().expect("mappings"))
                .into_iter()
                .map(|segment| {
                    (
                        (segment.generated_line, segment.generated_column),
                        (segment.source_line, segment.source_column),
                    )
                })
                .collect();
            let mut expected: Vec<_> = PREFIX
                .char_indices()
                .map(|(offset, _)| {
                    (
                        position(GENERATED, offset).expect("generated character"),
                        position(SOURCE, offset).expect("original character"),
                    )
                })
                .collect();
            expected.push((
                position(GENERATED, PREFIX.len() + "_createElementVNode(\"".len()).expect("tag"),
                position(SOURCE, PREFIX.len() + 1).expect("tag"),
            ));
            expected.extend(SUFFIX.char_indices().map(|(offset, _)| {
                (
                    position(GENERATED, GENERATED.len() - SUFFIX.len() + offset)
                        .expect("generated suffix"),
                    position(SOURCE, SOURCE.len() - SUFFIX.len() + offset)
                        .expect("original suffix"),
                )
            }));
            assert_eq!(actual, expected);
        }
        assert_eq!(ctx.finish_authored_calls(), Ok(()));
    }

    // The old structural-For alias emits this ordinary mapped expression. Its
    // exact source origin is among the complete new prefix points above.
    let parameter = PREFIX.find('値').expect("actual original parameter");
    let mut old = crate::codegen::CodegenContext::new(crate::CodegenOptions {
        source_map: true,
        ..Default::default()
    });
    old.source = SOURCE.into();
    let expression = ExpressionNode::Simple(Box::new_in(
        SimpleExpressionNode::new(
            "値",
            false,
            SourceLocation::new(parameter as u32, (parameter + "値".len()) as u32),
        ),
        &&allocator,
    ));
    crate::codegen::expression::generate_expression(&mut old, &expression);
    let json: serde_json::Value = serde_json::from_str(
        old.source_map("old.vue", SOURCE)
            .as_deref()
            .expect("old alias map"),
    )
    .expect("old JSON");
    let old_origins: Vec<_> = decode_mappings(json["mappings"].as_str().expect("old mappings"))
        .into_iter()
        .map(|segment| (segment.source_line, segment.source_column))
        .collect();
    assert_eq!(
        old_origins,
        [position(SOURCE, parameter).expect("known parameter origin")]
    );
}

std::thread_local! {
    static COMPOSER_LINK_COUNTS: RefCell<Vec<usize>> = const { RefCell::new(Vec::new()) };
}

fn compose(doc: &EmitDocument, source: &str) -> String {
    COMPOSER_LINK_COUNTS.with(|counts| counts.borrow_mut().push(doc.links().len()));
    doc.source_map("composed.vue", source)
}

#[test]
fn existing_composer_runs_once_for_old_and_dense_new_maps_in_the_same_order() {
    let allocator = Allocator::new();
    let element = body(&allocator);
    let mut new = context(attach(&element), true);
    crate::codegen::element::generate_element(&mut new, &element);
    let original_links = new.out.links().to_vec();
    let mut old = crate::codegen::CodegenContext::new(crate::CodegenOptions {
        source_map: true,
        ..Default::default()
    });
    old.source = SOURCE.into();
    old.out.push_linked("rows", Span::new(0, 4));
    let expected_old = old.out.source_map("composed.vue", SOURCE);
    // Match the composer's filename before comparing complete maps.
    new.options.filename = "composed.vue".into();
    let expected_new = new.source_map_with_authored_calls(SOURCE);
    COMPOSER_LINK_COUNTS.with(|counts| counts.borrow_mut().clear());
    {
        let _scope = Composing::begin(SOURCE, compose);
        assert_eq!(old.source_map("composed.vue", SOURCE), Some(expected_old));
        assert_eq!(new.source_map_with_authored_calls(SOURCE), expected_new);
    }
    assert_eq!(new.out.links(), original_links);
    let dense_count = super::PREFIX.chars().count() + ";\n})".chars().count() + 1;
    COMPOSER_LINK_COUNTS.with(|counts| assert_eq!(*counts.borrow(), [1, dense_count]));
}

#[test]
fn malformed_or_overlapping_private_gap_records_cannot_return_a_positive_map() {
    let allocator = Allocator::new();
    for overlap in [false, true] {
        let element = body(&allocator);
        let mut ctx = context(attach(&element), true);
        crate::codegen::element::generate_element(&mut ctx, &element);
        let state = ctx.authored_calls.as_mut().expect("actual calls");
        let gaps = state.gaps.as_mut().expect("actual recorded gaps");
        if overlap {
            let first = gaps.first().copied().expect("prefix");
            gaps.push(first);
        } else {
            gaps.first_mut().expect("prefix").0.end -= 1;
        }
        assert_eq!(ctx.source_map_with_authored_calls(SOURCE), None);
        assert_eq!(
            ctx.finish_authored_calls().err().map(|error| error.kind),
            Some(super::ErrorKind::InvalidGeometry)
        );
    }
}
