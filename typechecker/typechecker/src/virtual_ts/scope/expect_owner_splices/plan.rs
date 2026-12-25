//! Which owners move, and the proof that their move keeps TS control flow.
//!
//! An owner owns its element's opening tag, and its checks move only within
//! the block chain they are emitted in, to the end of that tag's bindings.
//! A call in the sole native owner's own binding stays before its listener.
//! The flow proof excludes assignments and calls across the move, so the
//! statements a move crosses are reads, fresh generated declarations,
//! uninvoked functions and `if` blocks whose ends merge their branches back:
//! every user binding has the same flow type at both ends of the move. What
//! moves is itself made of reads, check-only declarations and functions that
//! are created but not run (listeners, `v-model` write-backs, callback props),
//! so it changes nothing the statements after it see. TypeScript narrows only
//! through assignments and assertion calls, and a write-back's assignment
//! sits in a function, where TypeScript's assignment analysis does not
//! depend on its position. Children are not the owner's and stay in place.

use vize_ast::{ElementNode, ElementType, ExpressionNode, PropNode, TemplateChildNode};
use vize_carton::FxHashSet;
use vize_semantic::analysis::ComponentUsage;
use vize_semantic::{BindingType, ScopeData, ScopeId, ScopeKind};

use super::{SplicePoint, Streams};
use crate::virtual_ts::expressions::is_v_if_chain_boundary;
use crate::virtual_ts::scope::context::ComponentPropsContext;
use crate::virtual_ts::scope::root_owner_packets::RelocationSafety;
use crate::virtual_ts::types::VirtualTsCheckOptions;

pub(super) fn collect_owners<'n, 'a>(
    children: &'n [TemplateChildNode<'a>],
    targets: &FxHashSet<(usize, usize)>,
    owners: &mut Vec<&'n ElementNode<'a>>,
) {
    for child in children {
        match child {
            TemplateChildNode::Element(element) => {
                let span = (
                    element.loc.span.start as usize,
                    element.loc.span.end as usize,
                );
                if targets.contains(&span) {
                    owners.push(element);
                }
                collect_owners(&element.children, targets, owners);
            }
            TemplateChildNode::If(node) => {
                for branch in &node.branches {
                    collect_owners(&branch.children, targets, owners);
                }
            }
            TemplateChildNode::IfBranch(branch) => {
                collect_owners(&branch.children, targets, owners)
            }
            TemplateChildNode::For(node) => collect_owners(&node.children, targets, owners),
            _ => {}
        }
    }
}

/// What the plan reads besides the owner itself.
pub(super) struct PlanInputs<'p, 'a, 't> {
    pub(super) ctx: &'p ComponentPropsContext<'a, 't>,
    pub(super) streams: Streams<'p, 'p>,
    pub(super) check_options: VirtualTsCheckOptions,
    pub(super) safety: &'p RelocationSafety<'p>,
}

/// The owner's scope and what moves to its splice point, if relocation is
/// proven: its bindings are one run of that scope's ordered stream that ends
/// outside any `v-if` chain, the scopes its tag opens are listeners, and a
/// component's replay holds only its own checks.
pub(super) fn plan_owner<'a, 't>(
    inputs: &PlanInputs<'_, '_, '_>,
    element: &ElementNode<'_>,
    usage: Option<(usize, &'a ComponentUsage)>,
    binding_type: impl Fn(&str) -> Option<BindingType>,
) -> Option<(u32, SplicePoint<'a, 't>)> {
    let ctx = inputs.ctx;
    let (start, end) = (element.loc.span.start, element.loc.span.end);
    let component = match element.tag_type {
        ElementType::Element => false,
        ElementType::Component => true,
        ElementType::Slot | ElementType::Template => return None,
    };
    let static_arg = |arg: Option<&ExpressionNode<'_>>| matches!(arg, Some(ExpressionNode::Simple(arg)) if arg.is_static);
    let props_supported = element.props.iter().all(|prop| match prop {
        PropNode::Attribute(_) => true,
        PropNode::Directive(directive) => match directive.name {
            "for" | "if" | "else-if" | "else" => true,
            "bind" | "on" if static_arg(directive.arg.as_ref()) => true,
            // A spread and a `v-model` are a component's props and events.
            "bind" if component => directive.arg.is_none(),
            "model" if component => directive.arg.is_none() || static_arg(directive.arg.as_ref()),
            _ => false,
        },
    });
    if !props_supported || (component != usage.is_some()) {
        return None;
    }
    let own = owned_run(ctx.summary, inputs.streams, (start, end), None);
    let anchor = usage.map(|(_, usage)| usage.scope_id.as_u32());
    let scope = own.or_else(|| owned_run(ctx.summary, inputs.streams, (start, end), anchor))?;
    let kind = ctx.summary.scopes.get_scope(ScopeId::new(scope))?.kind;
    let mut moved = Vec::new();
    for candidate in ctx.summary.scopes.iter() {
        if candidate.span.start < start
            || candidate.span.end > end
            || candidate.id.as_u32() == scope
        {
            continue;
        }
        // A component's deeper scopes sit in a moved listener; a native
        // owner keeps refusing a nested one.
        if candidate.parent().map(|parent| parent.as_u32()) != Some(scope) {
            if !component && matches!(candidate.data(), ScopeData::EventHandler(_)) {
                return None;
            }
            continue;
        }
        match candidate.data() {
            ScopeData::EventHandler(data) => {
                if data.event_name_is_dynamic
                    || !data
                        .handler_expression
                        .as_ref()
                        .is_some_and(|handler| inputs.safety.deferred_handler(handler.as_str()))
                {
                    return None;
                }
            }
            // An inline callback's parameters; its creation is the binding.
            ScopeData::Callback(_) => continue,
            _ if component => return None,
            _ => continue,
        }
        moved.push(candidate.id);
    }
    // Without a binding or an opened scope, its replay is its only part.
    if own.is_none() && moved.is_empty() {
        return None;
    }
    let usage = match usage {
        Some((idx, usage)) => {
            let movable = matches!(kind, ScopeKind::VFor | ScopeKind::VSlot)
                && inputs.check_options.check_props
                && usage.end == end
                && usage.scope_id.as_u32() == scope
                && ctx.explicit_generics.alias(usage.start).is_none()
                && !ctx.dynamic_aliases.is_scoped(usage.start)
                && binding_type(usage.name.as_str()) == Some(BindingType::SetupConst)
                && usage.props.iter().all(|prop| !prop.name_is_dynamic)
                && usage.events.iter().all(|event| !event.name_is_dynamic)
                && usage.slots.iter().all(|slot| !slot.name_is_dynamic);
            if !movable {
                return None;
            }
            Some((idx, usage))
        }
        None if moved.is_empty() || !inputs.check_options.check_event_handlers() => return None,
        None => None,
    };
    Some((
        scope,
        SplicePoint {
            end,
            names: None,
            scopes: moved,
            usage,
        },
    ))
}

/// The one scope that holds every binding of the owner, as a contiguous run
/// of its ordered stream whose end is a statement boundary of that stream.
pub(super) fn owned_run(
    summary: &vize_semantic::Croquis,
    (expressions, skipped, enclosing_guards): Streams<'_, '_>,
    (start, end): (u32, u32),
    anchor: Option<u32>,
) -> Option<u32> {
    let mut owned = None;
    for (&scope, exprs) in expressions {
        let first = exprs
            .iter()
            .position(|expr| start <= expr.start && expr.start < end);
        let Some(first) = first else {
            continue;
        };
        let kind = summary.scopes.get_scope(ScopeId::new(scope))?.kind;
        if matches!(kind, ScopeKind::EventHandler) {
            continue;
        }
        let run = exprs.get(first..)?;
        let len = run.iter().take_while(|expr| expr.start < end).count();
        let owner = run.get(..len)?;
        let guarded = owner.iter().any(|expr| expr.vif_guard.is_some());
        // A loop wrapped in its parent's guard strips it from the whole
        // stream, and a split inside a v-if chain would cut a branch apart.
        if owned.is_some()
            || !ordered(exprs)
            || owner.iter().any(|expr| expr.end > end)
            || (guarded
                && (enclosing_guards.contains_key(&scope)
                    || !is_v_if_chain_boundary(exprs, skipped, first + len)))
        {
            return None;
        }
        owned = Some(scope);
    }
    // A component with no binding of its own goes where its scope's stream
    // reaches its end: its authored position among its siblings.
    let scope = match owned {
        Some(scope) => scope,
        None => {
            let scope = anchor?;
            let exprs = expressions.get(&scope).map_or(&[][..], Vec::as_slice);
            let at = exprs.partition_point(|expr| expr.start < end);
            if enclosing_guards.contains_key(&scope)
                || !ordered(exprs)
                || !is_v_if_chain_boundary(exprs, skipped, at)
            {
                return None;
            }
            scope
        }
    };
    let kind = summary.scopes.get_scope(ScopeId::new(scope))?.kind;
    matches!(
        kind,
        ScopeKind::VFor
            | ScopeKind::VSlot
            | ScopeKind::ScriptSetup
            | ScopeKind::JsGlobalUniversal
            | ScopeKind::JsGlobalBrowser
            | ScopeKind::JsGlobalNode
            | ScopeKind::VueGlobal
    )
    .then_some(scope)
}

fn ordered(exprs: &[&vize_semantic::TemplateExpression]) -> bool {
    exprs.windows(2).all(|pair| match pair {
        [a, b] => a.start <= b.start,
        _ => true,
    })
}
