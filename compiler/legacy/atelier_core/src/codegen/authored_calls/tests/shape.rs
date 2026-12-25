//! Parent shape laws compare an attached body to the existing opaque expression
//! child role, while the real body still registers its normal VNode helper.

use super::{EXPRESSION, SOURCE, attach, body, context};
use crate::{
    AttributeNode, CompoundExpressionChild, CompoundExpressionNode, ElementNode, ElementType,
    ExpressionNode, ForNode, ForParseResult, IfBranchNode, IfNode, PropNode, RuntimeHelper,
    SimpleExpressionNode, SourceLocation, TemplateChildNode, TextNode,
};
use vize_shared_lib::{Allocator, Box};

fn expression<'a>(allocator: &'a Allocator, code: &'a str) -> TemplateChildNode<'a> {
    let mut expression = CompoundExpressionNode::new(allocator, SourceLocation::STUB);
    expression
        .children
        .push(CompoundExpressionChild::String(code));
    TemplateChildNode::CompoundExpression(Box::new_in(expression, &allocator))
}

fn template<'a>(allocator: &'a Allocator, child: TemplateChildNode<'a>) -> TemplateChildNode<'a> {
    let mut node = ElementNode::new(allocator, "template", SourceLocation::STUB);
    node.tag_type = ElementType::Template;
    node.children.push(child);
    TemplateChildNode::Element(Box::new_in(node, &allocator))
}

fn conditional<'a>(
    allocator: &'a Allocator,
    child: TemplateChildNode<'a>,
) -> TemplateChildNode<'a> {
    let mut branch = IfBranchNode::new(allocator, None, SourceLocation::STUB);
    branch.children.push(child);
    let mut node = IfNode::new(allocator, SourceLocation::STUB);
    node.branches.push(branch);
    TemplateChildNode::If(Box::new_in(node, &allocator))
}

fn simple<'a>(allocator: &'a Allocator, content: &'a str) -> ExpressionNode<'a> {
    ExpressionNode::Simple(Box::new_in(
        SimpleExpressionNode::new(content, false, SourceLocation::STUB),
        &allocator,
    ))
}

fn list<'a>(allocator: &'a Allocator, child: TemplateChildNode<'a>) -> TemplateChildNode<'a> {
    let mut node = ForNode {
        source: simple(allocator, "groups"),
        value_alias: Some(simple(allocator, "group")),
        key_alias: None,
        object_index_alias: None,
        parse_result: ForParseResult::new(
            simple(allocator, "groups"),
            Some(simple(allocator, "group")),
            None,
            None,
        ),
        children: vize_shared_lib::Vec::new_in(&allocator),
        loc: SourceLocation::STUB,
    };
    node.children.push(child);
    TemplateChildNode::For(Box::new_in(node, &allocator))
}

#[test]
fn branches_and_template_unwraps_keep_expression_owned_branch_keys() {
    let allocator = Allocator::new();
    for wrapped in [false, true] {
        let body = body(&allocator);
        let mut actual = context(attach(&body), false);
        let child = TemplateChildNode::Element(body);
        let child = if wrapped {
            template(&allocator, child)
        } else {
            child
        };
        let node = conditional(&allocator, child);
        crate::codegen::node::generate_node(&mut actual, &node);
        let mut expected = context(super::AuthoredElementCalls::new(SOURCE), false);
        let child = expression(&allocator, EXPRESSION);
        let child = if wrapped {
            template(&allocator, child)
        } else {
            child
        };
        crate::codegen::node::generate_node(&mut expected, &conditional(&allocator, child));
        assert_eq!(actual.code_as_str(), expected.code_as_str());
        assert_eq!(actual.v_if_branch_counter, expected.v_if_branch_counter);
        assert_eq!(actual.finish_authored_calls(), Ok(()));
    }
}

#[test]
fn list_key_classification_and_template_unwrap_do_not_steal_body_props() {
    let allocator = Allocator::new();
    for wrapped in [false, true] {
        let mut body = body(&allocator);
        let mut key = AttributeNode::new("key", SourceLocation::STUB);
        key.value = Some(TextNode::new("row", SourceLocation::STUB));
        body.props
            .push(PropNode::Attribute(Box::new_in(key, &&allocator)));
        let mut actual = context(attach(&body), false);
        let child = TemplateChildNode::Element(body);
        let child = if wrapped {
            template(&allocator, child)
        } else {
            child
        };
        crate::codegen::node::generate_node(&mut actual, &list(&allocator, child));
        let mut expected = context(super::AuthoredElementCalls::new(SOURCE), false);
        let child = expression(
            &allocator,
            "rows.map(function owner(item) {\nreturn _createElementVNode(\"i\", { key: \"row\" });\n})",
        );
        let child = if wrapped {
            template(&allocator, child)
        } else {
            child
        };
        crate::codegen::node::generate_node(&mut expected, &list(&allocator, child));
        assert_eq!(actual.code_as_str(), expected.code_as_str());
        assert!(!actual.in_v_for);
        assert_eq!(actual.finish_authored_calls(), Ok(()));
    }
}

#[test]
fn parent_static_cache_cannot_cache_an_authored_call_as_a_static_body() {
    let allocator = Allocator::new();
    let body = body(&allocator);
    let mut actual = context(attach(&body), false);
    actual.static_cache = true;
    let mut children = vize_shared_lib::Vec::new_in(&&allocator);
    children.push(TemplateChildNode::Element(body));
    crate::codegen::children::generate_children(&mut actual, &children);
    assert_eq!(
        actual.code_as_str(),
        "[\n  rows.map(function owner(item) {\nreturn _createElementVNode(\"i\");\n})\n]"
    );
    assert_eq!(actual.cache_index, 0);
    assert_eq!(actual.finish_authored_calls(), Ok(()));
}

#[test]
fn ordinary_body_transform_walk_and_helpers_need_no_new_public_child_variant() {
    let allocator = Allocator::new();
    let source = "<section><span>{{ item }}</span></section>";
    let (mut root, errors) = crate::parser::parse(&allocator, source);
    assert!(errors.is_empty());
    let mut calls = super::AuthoredElementCalls::new(source);
    let [TemplateChildNode::Element(element)] = root.children.as_slice() else {
        panic!("element fixture");
    };
    calls
        .attach(element, vize_shared_lib::Span::new(0, source.len() as u32))
        .expect("actual body before transform");
    let mut ctx = crate::lane::TransformContext::new(
        &allocator,
        source,
        crate::TransformOptions {
            prefix_identifiers: false,
            hoist_static: false,
            cache_handlers: false,
            ..Default::default()
        },
    );
    crate::lane::traverse::traverse_children(&mut ctx, &mut root.children);
    assert!(ctx.errors.is_empty());
    assert_eq!(ctx.helpers.count(RuntimeHelper::CreateElementVNode), 2);
    assert_eq!(ctx.helpers.count(RuntimeHelper::ToDisplayString), 1);
    assert_eq!(ctx.hoists.len(), 0);
    assert_eq!(ctx.cached.len(), 0);
    let actual = super::generate_with_authored_element_calls(
        &root,
        Default::default(),
        None,
        true,
        true,
        calls,
    )
    .expect("same body after the whole transform");
    assert_eq!(
        actual.preamble.as_str(),
        "const { toDisplayString: _toDisplayString, createElementVNode: _createElementVNode } = Vue\n"
    );
}
