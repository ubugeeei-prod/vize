//! A component's bound `:key` under `exactOptionalPropertyTypes`.
//!
//! Vue passes a component's `key` through `VNodeProps`, which declares
//! `key?: PropertyKey` with no explicit `undefined`. `vue-tsc` checks it as part
//! of the component's whole props object, so under `exactOptionalPropertyTypes`
//! a key that may be `undefined` is rejected (`TS2379` on the component's tag),
//! while without the option an `undefined` key is accepted.
//!
//! Only the option-on contract is checked here. Without it the key keeps its
//! historical shape, an ordinary checked expression with no target type.
//! Native elements resolve `key` through `ReservedProps`, whose declared
//! `PropertyKey | undefined` admits `undefined` either way, so they keep their
//! own element-table check.

use super::{NativePropBinding, NativePropTarget};
use crate::virtual_ts::{TextBuf, generated_names};
use vize_relief::{DirectiveNode, ElementNode, ElementType, ExpressionNode};

/// The `:key` binding of a component element, anchored at the tag name, which
/// is where `vue-tsc` reports a whole-props rejection.
pub(super) fn binding(
    element: &ElementNode<'_>,
    directive: &DirectiveNode<'_>,
) -> Option<((u32, u32), NativePropBinding)> {
    if element.tag_type != ElementType::Component || directive.name != "bind" {
        return None;
    }
    let ExpressionNode::Simple(argument) = directive.arg.as_ref()? else {
        return None;
    };
    if !argument.is_static || argument.content != "key" {
        return None;
    }
    let value = directive.exp.as_ref()?.loc().span;
    let tag_start = element.loc.span.start + 1;
    let tag_end = tag_start + u32::try_from(element.tag.len()).ok()?;
    Some((
        (value.start, value.end),
        NativePropBinding {
            target: NativePropTarget::ComponentKey,
            name_start: tag_start,
            name_end: tag_end,
        },
    ))
}

/// `PropertyKey` when the program enables `exactOptionalPropertyTypes`, and
/// `unknown` otherwise. The test is the option's own definition: an optional
/// property holding `undefined` fits an optional `never` property only when
/// optionality still adds `undefined`.
pub(super) fn generate(ts: &mut TextBuf) {
    ts.push_str(": ({ k?: undefined } extends { k?: never } ? unknown : ");
    ts.push_str(generated_names::lib("PropertyKey").as_str());
    ts.push_str(") = ");
}
