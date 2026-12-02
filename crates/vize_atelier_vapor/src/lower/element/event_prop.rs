//! Component-style listeners passed as lazy props to components and outlets.

use super::{
    Box, ExpressionNode, IRProp, SimpleExpressionNode, SourceLocation, TransformContext, Vec,
};
use vize_atelier_core::DirectiveNode;

#[inline]
pub(super) fn lower_listener_prop<'a>(
    ctx: &TransformContext<'a>,
    dir: &DirectiveNode<'a>,
) -> Option<IRProp<'a>> {
    let modifiers = (!dir.modifiers.is_empty()).then(|| {
        let event = match dir.arg.as_ref() {
            Some(ExpressionNode::Simple(arg)) if arg.is_static => Some(arg.content),
            _ => None,
        };
        &*ctx
            .allocator
            .as_oxc()
            .alloc(crate::ir::EventModifiers::from_names(
                ctx.allocator,
                event,
                dir.modifiers.iter().map(|modifier| modifier.content),
            ))
    });
    let mut key = match dir.arg.as_ref() {
        Some(ExpressionNode::Simple(event)) if event.is_static => {
            let name = vize_atelier_core::steps::create_on_name(
                modifiers.map_or(event.content, |modifiers| {
                    modifiers.event_name(event.content)
                }),
            );
            SimpleExpressionNode::new(ctx.allocator.alloc_str(&name), true, event.loc.clone())
        }
        Some(ExpressionNode::Simple(event)) => SimpleExpressionNode::from_node(event),
        None if dir.exp.is_some() => SimpleExpressionNode::new("$", true, SourceLocation::STUB),
        _ => return None,
    };
    key.is_handler_key = true;
    let values = if let Some(ExpressionNode::Simple(value)) = dir.exp.as_ref() {
        Vec::from_value_in(
            Box::new_in(SimpleExpressionNode::from_node(value), &ctx.allocator),
            &ctx.allocator,
        )
    } else {
        Vec::new_in(&ctx.allocator)
    };
    let mut prop = IRProp::new(Box::new_in(key, &ctx.allocator), values, true);
    prop.handler_modifiers = modifiers;
    Some(prop)
}
