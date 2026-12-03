//! Exact code and current-span laws for one rendered compound child.

use super::{generate_compound_expression, verified_element_gaps};
use crate::codegen::context::CodegenContext;
use crate::options::CodegenOptions;
use crate::{CompoundExpressionChild, CompoundExpressionNode, ElementNode, SourceLocation};
use vize_l0::{Allocator, Box, Span};

const PREFIX: &str = "values.map(function owner(item) {\nreturn ";
const SUFFIX: &str = ";\n})";
const SOURCE: &str = "values.map(function owner(item) {\nreturn <i/>;\n})";

fn compound<'a>(allocator: &'a Allocator) -> CompoundExpressionNode<'a> {
    let mut compound =
        CompoundExpressionNode::new(allocator, SourceLocation::new(0, SOURCE.len() as u32));
    compound
        .children
        .push(CompoundExpressionChild::String(PREFIX));
    compound
        .children
        .push(CompoundExpressionChild::Element(Box::new_in(
            ElementNode::new(
                allocator,
                "i",
                SourceLocation::new(PREFIX.len() as u32, (PREFIX.len() + 4) as u32),
            ),
            &allocator,
        )));
    compound
        .children
        .push(CompoundExpressionChild::String(SUFFIX));
    compound
}

#[test]
fn embedded_element_keeps_original_function_chunks_and_verified_source_gaps() {
    let allocator = Allocator::new();
    let compound = compound(&allocator);
    for mapped in [false, true] {
        let mut ctx = CodegenContext::new(CodegenOptions {
            source_map: mapped,
            ..Default::default()
        });
        ctx.source = SOURCE.into();
        assert_eq!(verified_element_gaps(&ctx, &compound), mapped.then_some(0));
        generate_compound_expression(&mut ctx, &compound);
        assert_eq!(
            ctx.code_as_str(),
            "values.map(function owner(item) {\nreturn _createElementVNode(\"i\");\n})"
        );
        let authored: std::vec::Vec<_> = ctx.out.links().iter().map(|link| link.authored).collect();
        assert_eq!(
            authored,
            if mapped {
                vec![
                    Span::new(0, PREFIX.len() as u32),
                    Span::new(PREFIX.len() as u32 + 1, PREFIX.len() as u32 + 2),
                    Span::new((PREFIX.len() + 4) as u32, SOURCE.len() as u32),
                ]
            } else {
                vec![]
            }
        );
    }
}

#[test]
fn synthetic_literal_chunks_do_not_claim_authored_gap_links() {
    let allocator = Allocator::new();
    let mut compound = compound(&allocator);
    compound.children[0] = CompoundExpressionChild::String("synthetic(");
    compound.children[2] = CompoundExpressionChild::String(")");
    let mut ctx = CodegenContext::new(CodegenOptions {
        source_map: true,
        ..Default::default()
    });
    ctx.source = SOURCE.into();
    assert_eq!(verified_element_gaps(&ctx, &compound), None);
    generate_compound_expression(&mut ctx, &compound);
    assert_eq!(ctx.code_as_str(), "synthetic(_createElementVNode(\"i\"))");
    assert_eq!(
        ctx.out
            .links()
            .iter()
            .map(|link| link.authored)
            .collect::<std::vec::Vec<_>>(),
        vec![Span::new(PREFIX.len() as u32 + 1, PREFIX.len() as u32 + 2)]
    );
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
