//! Call-policy operands precede the independent authored prop surface.

use super::{ComplexityAnalysis, PageWalk, owner_bindings, score, score_binding};
use crate::op::{BindingOp, ComponentCallee, ComponentOp};

/// Callee expressions execute before props, while binding ids retain page order.
pub(in crate::analysis) fn component_bindings(
    walk: &mut PageWalk,
    component: &ComponentOp<'_>,
    depth: u32,
    facts: &mut ComplexityAnalysis,
) -> u32 {
    match &component.callee {
        ComponentCallee::Asset(_)
        | ComponentCallee::ResolvedAssetSlots(_)
        | ComponentCallee::ResolvedAssetArray(_)
        | ComponentCallee::RuntimeValue(_, _) => {
            owner_bindings(walk, &component.bindings, depth, facts)
        }
        ComponentCallee::DirectValue(value, _) => {
            let id = walk.mint_attached();
            score(value.expression, id, depth, facts);
            owner_bindings(walk, &component.bindings, depth, facts)
        }
        ComponentCallee::FrameworkSelection(selection) => {
            let selected = component.callee_binding().ok().flatten();
            if let Some(BindingOp::Bind(bind)) = selected {
                let mut selected_walk = walk.clone();
                selected_walk.skip(selection.index());
                let id = selected_walk.mint_attached();
                if let Some(value) = bind.value {
                    score(value, id, depth, facts);
                }
            }
            let mut scoped = false;
            for binding in &component.bindings {
                let id = walk.mint_attached();
                if !selected.is_some_and(|actual| core::ptr::eq(actual, binding)) {
                    scoped |= score_binding(binding, id, depth, facts);
                }
            }
            if scoped { depth + 1 } else { depth }
        }
    }
}
