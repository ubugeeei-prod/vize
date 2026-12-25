//! Exact contextual envelope, helper and map laws. No callback subcompile.

use super::{
    AuthoredElementCalls, CallEnvelopeError, ErrorKind, generate_with_authored_element_calls,
};
use crate::codegen::{CodegenContext, generate_with_vnode_factory_and_child_values};
use crate::{ElementNode, ElementType, Namespace, RootNode, SourceLocation, TemplateChildNode};
use vize_shared_lib::{Allocator, Box, Span};

const PREFIX: &str = "rows.map(function owner(item) {\nreturn ";
const SOURCE: &str = "rows.map(function owner(item) {\nreturn <i/>;\n})";
const EXPRESSION: &str = "rows.map(function owner(item) {\nreturn _createElementVNode(\"i\");\n})";

fn body<'a>(allocator: &'a Allocator) -> Box<'a, ElementNode<'a>> {
    Box::new_in(
        ElementNode::new(
            allocator,
            "i",
            SourceLocation::new(PREFIX.len() as u32, (PREFIX.len() + 4) as u32),
        ),
        &allocator,
    )
}

#[expect(
    clippy::expect_used,
    reason = "fixture helper requires an actual attached body"
)]
fn attach(body: &ElementNode<'_>) -> AuthoredElementCalls<'static> {
    let mut calls = AuthoredElementCalls::new(SOURCE);
    calls
        .attach(body, Span::new(0, SOURCE.len() as u32))
        .expect("actual body");
    calls
}

fn context(calls: AuthoredElementCalls<'_>, mapped: bool) -> CodegenContext {
    let mut ctx = CodegenContext::new(crate::CodegenOptions {
        source_map: mapped,
        ..Default::default()
    });
    ctx.source = calls.source.into();
    ctx.authored_calls = calls.calls.map(|calls| {
        std::boxed::Box::new(super::CallState {
            calls,
            error: None,
            gaps: None,
        })
    });
    ctx
}

#[test]
fn actual_body_moves_keep_exact_function_chunks_and_source_gap_links() {
    let allocator = Allocator::new();
    for mapped in [false, true] {
        let body = body(&allocator);
        let calls = attach(&body);
        let mut root = RootNode::new(&allocator, SOURCE);
        root.children.push(TemplateChildNode::Element(body));
        let actual = generate_with_authored_element_calls(
            &root,
            crate::CodegenOptions {
                source_map: mapped,
                ..Default::default()
            },
            None,
            true,
            true,
            calls,
        )
        .expect("all attached bodies emitted");
        assert_eq!(
            actual.code.as_str(),
            "function render(_ctx, _cache, $props, $setup, $data, $options) {\n  return rows.map(function owner(item) {\nreturn _createElementVNode(\"i\");\n})\n}"
        );
        assert_eq!(
            actual.preamble.as_str(),
            "const { createElementVNode: _createElementVNode } = Vue\n"
        );
        assert_eq!(actual.map.is_some(), mapped);
        if let Some(map) = actual.map {
            let json: serde_json::Value = serde_json::from_str(&map).expect("complete map");
            assert_eq!(json["sourcesContent"], serde_json::json!([SOURCE]));
        }
    }
    let body = body(&allocator);
    let mut ctx = context(attach(&body), true);
    crate::codegen::element::generate_element(&mut ctx, &body);
    assert_eq!(ctx.code_as_str(), EXPRESSION);
    assert_eq!(
        ctx.out
            .links()
            .iter()
            .map(|link| link.authored)
            .collect::<Vec<_>>(),
        vec![
            Span::new(0, PREFIX.len() as u32),
            Span::new(PREFIX.len() as u32 + 1, PREFIX.len() as u32 + 2),
            Span::new((PREFIX.len() + 4) as u32, SOURCE.len() as u32),
        ]
    );
    assert_eq!(ctx.finish_authored_calls(), Ok(()));
}

#[test]
fn ordinary_entries_and_empty_additive_input_keep_complete_old_output() {
    let allocator = Allocator::new();
    let mut root = RootNode::new(&allocator, SOURCE);
    root.children
        .push(TemplateChildNode::Element(body(&allocator)));
    for mapped in [false, true] {
        let options = || crate::CodegenOptions {
            source_map: mapped,
            ..Default::default()
        };
        let old = generate_with_vnode_factory_and_child_values(
            &root,
            options(),
            None,
            true,
            Some(SOURCE),
            true,
        );
        let new = generate_with_authored_element_calls(
            &root,
            options(),
            None,
            true,
            true,
            AuthoredElementCalls::new(SOURCE),
        )
        .expect("no pending records");
        assert_eq!(
            (&new.code, &new.preamble, &new.map),
            (&old.code, &old.preamble, &old.map)
        );
    }
}

#[test]
fn empty_carrier_uses_full_module_map_basis_with_a_globally_spanned_root_substring() {
    use crate::codegen::tests::decode_mappings;

    const FULL_SOURCE: &str = "const before = 1;\nconst view = <i/>;\n";
    let allocator = Allocator::new();
    let start = FULL_SOURCE.find("<i/>").expect("original body") as u32;
    let mut root = RootNode::new(&allocator, "<i/>");
    root.loc = SourceLocation::new(start, start + 4);
    root.children.push(TemplateChildNode::Element(Box::new_in(
        ElementNode::new(&allocator, "i", root.loc.clone()),
        &&allocator,
    )));
    let calls = AuthoredElementCalls::new(FULL_SOURCE);
    assert!(calls.is_empty());
    let actual = generate_with_authored_element_calls(
        &root,
        crate::CodegenOptions {
            source_map: true,
            ..Default::default()
        },
        None,
        true,
        true,
        calls,
    )
    .expect("empty envelope ledger retains its explicit source");
    assert_eq!(
        actual.code.as_str(),
        "function render(_ctx, _cache, $props, $setup, $data, $options) {\n  return (_createElementVNode(\"i\"))\n}"
    );
    let json: serde_json::Value =
        serde_json::from_str(actual.map.as_deref().expect("complete map")).expect("map JSON");
    assert_eq!(json["sourcesContent"], serde_json::json!([FULL_SOURCE]));
    assert_eq!(json["names"], serde_json::json!([]));
    let decoded: Vec<_> = decode_mappings(json["mappings"].as_str().expect("complete mappings"))
        .into_iter()
        .map(|segment| {
            (
                segment.generated_line,
                segment.generated_column,
                segment.source_line,
                segment.source_column,
                segment.name,
            )
        })
        .collect();
    assert_eq!(
        decoded,
        [
            (0, 0, 1, 13, None),
            (1, 9, 1, 13, None),
            (1, 31, 1, 14, None)
        ]
    );
}

#[test]
fn copied_foreign_changed_duplicate_and_missing_bodies_cannot_claim_consumption() {
    let allocator = Allocator::new();
    let actual = body(&allocator);
    let foreign = body(&allocator);
    let mut ctx = context(attach(&actual), false);
    assert!(!ctx.is_authored_call(&foreign));
    crate::codegen::element::generate_element(&mut ctx, &foreign);
    assert_eq!(ctx.code_as_str(), "_createElementVNode(\"i\")");
    assert_eq!(
        ctx.finish_authored_calls(),
        Err(CallEnvelopeError {
            kind: ErrorKind::MissingEmission,
            span: actual.loc.span
        })
    );
    let mut ctx = context(attach(&actual), false);
    crate::codegen::element::generate_element(&mut ctx, &actual);
    crate::codegen::element::generate_element(&mut ctx, &actual);
    assert_eq!(
        ctx.finish_authored_calls(),
        Err(CallEnvelopeError {
            kind: ErrorKind::RepeatedEmission,
            span: actual.loc.span
        })
    );
    let mut changed = body(&allocator);
    let mut ctx = context(attach(&changed), false);
    changed.loc.span.end -= 1;
    crate::codegen::element::generate_element(&mut ctx, &changed);
    assert_eq!(
        ctx.finish_authored_calls(),
        Err(CallEnvelopeError {
            kind: ErrorKind::ChangedBody,
            span: actual.loc.span
        })
    );
    let mut calls = attach(&actual);
    assert_eq!(
        calls.attach(&actual, Span::new(0, SOURCE.len() as u32)),
        Err(CallEnvelopeError {
            kind: ErrorKind::DuplicateAttachment,
            span: actual.loc.span
        })
    );
    assert!(!calls.is_empty());
    let root = RootNode::new(&allocator, SOURCE);
    assert_eq!(
        generate_with_authored_element_calls(&root, Default::default(), None, true, true, calls)
            .err(),
        Some(CallEnvelopeError {
            kind: ErrorKind::DuplicateAttachment,
            span: actual.loc.span
        })
    );
}

#[test]
fn invalid_utf8_geometry_and_non_native_attachment_are_retained_errors() {
    let allocator = Allocator::new();
    let mut element = ElementNode::new(&allocator, "i", SourceLocation::new(1, 2));
    let mut calls = AuthoredElementCalls::new("é<i/>");
    assert_eq!(
        calls
            .attach(&element, Span::new(0, 6))
            .err()
            .map(|error| error.kind),
        Some(ErrorKind::InvalidGeometry)
    );
    assert!(!calls.is_empty());
    element.tag_type = ElementType::Template;
    let mut calls = AuthoredElementCalls::new(SOURCE);
    assert_eq!(
        calls
            .attach(&element, Span::new(0, SOURCE.len() as u32))
            .err()
            .map(|error| error.kind),
        Some(ErrorKind::NonNativeBody)
    );
}

#[test]
fn normal_parent_namespace_is_used_without_promoting_the_enclosing_native_node() {
    let allocator = Allocator::new();
    let mut body = body(&allocator);
    body.ns = Namespace::Svg;
    let mut ctx = context(attach(&body), false);
    let mut parent = ElementNode::new(&allocator, "div", SourceLocation::STUB);
    parent.children.push(TemplateChildNode::Element(body));
    assert!(!crate::codegen::element::helpers::crosses_namespace_boundary(&ctx, &parent));
    crate::codegen::element::generate_element(&mut ctx, &parent);
    assert_eq!(
        ctx.code_as_str(),
        "_createElementVNode(\"div\", null, [\n  rows.map(function owner(item) {\nreturn (_openBlock(), _createElementBlock(\"i\"));\n})\n])"
    );
    assert_eq!(ctx.parent_ns, Namespace::Html);
    assert_eq!(ctx.finish_authored_calls(), Ok(()));
}

#[test]
fn contextual_entry_refuses_only_its_unsupported_cache_profiles() {
    let allocator = Allocator::new();
    for (inline, cache_handlers, hoist) in [
        (true, false, false),
        (false, true, false),
        (false, false, true),
    ] {
        let body = body(&allocator);
        let calls = attach(&body);
        let mut root = RootNode::new(&allocator, SOURCE);
        root.children.push(TemplateChildNode::Element(body));
        if hoist {
            root.hoists.push(None);
        }
        let actual = generate_with_authored_element_calls(
            &root,
            crate::CodegenOptions {
                inline,
                cache_handlers,
                ..Default::default()
            },
            None,
            true,
            true,
            calls,
        );
        assert_eq!(
            actual.err(),
            Some(CallEnvelopeError {
                kind: ErrorKind::UnsupportedCacheProfile,
                span: root.loc.span
            })
        );
    }
}

#[test]
fn context_and_envelope_carriers_preserve_send_and_sync() {
    fn assert_send_sync<T: Send + Sync>() {}
    assert_send_sync::<CodegenContext>();
    assert_send_sync::<AuthoredElementCalls<'static>>();
}

#[test]
fn canonical_alias_predicate_uses_the_emitter_registry_and_leaves_other_bindings_alone() {
    for name in [
        "_createElementVNode",
        "_createVNode",
        "_createTextVNode",
        "_Fragment",
        "_ssrRenderVNode",
    ] {
        assert!(crate::codegen::is_runtime_helper_alias(name), "{name}");
    }
    for name in ["createVNode", "_ctx", "_cache", "_createElementVNode2"] {
        assert!(!crate::codegen::is_runtime_helper_alias(name), "{name}");
    }
}

mod shape;

mod maps;
