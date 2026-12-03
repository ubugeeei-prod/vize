use super::{TransformContext, traverse_children};
use crate::{
    CompoundExpressionChild, CompoundExpressionNode, RuntimeHelper, TemplateChildNode,
    TransformOptions, parser::parse,
};
use vize_l0::Allocator;

#[test]
fn compound_element_descendants_run_the_real_transform_and_helper_walk() {
    let allocator = Allocator::new();
    let source = "<section><span>{{ item }}</span></section>";
    let (mut root, errors) = parse(&allocator, source);
    assert!(errors.is_empty());
    let Some(TemplateChildNode::Element(element)) = root.children.pop() else {
        panic!("element fixture");
    };
    let mut compound = CompoundExpressionNode::new(&allocator, crate::SourceLocation::STUB);
    compound.children.push(CompoundExpressionChild::String(
        "items.map(function (item) { return ",
    ));
    compound
        .children
        .push(CompoundExpressionChild::Element(element));
    compound
        .children
        .push(CompoundExpressionChild::String("; })"));
    root.children
        .push(TemplateChildNode::CompoundExpression(vize_l0::Box::new_in(
            compound,
            &&allocator,
        )));
    let mut ctx = TransformContext::new(
        &allocator,
        source,
        TransformOptions {
            prefix_identifiers: false,
            hoist_static: false,
            cache_handlers: false,
            ..Default::default()
        },
    );
    traverse_children(&mut ctx, &mut root.children);
    assert!(ctx.errors.is_empty());
    assert_eq!(ctx.helpers.count(RuntimeHelper::CreateElementVNode), 2);
    assert_eq!(ctx.helpers.count(RuntimeHelper::ToDisplayString), 1);
    assert_eq!(ctx.hoists.len(), 0);
    assert_eq!(ctx.cached.len(), 0);
}
