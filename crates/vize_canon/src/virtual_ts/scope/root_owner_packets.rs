//! Deferred checks for root owners with no mutable template dependencies.
//!
//! Reuse Croquis usage indices and event spans; these buffers are not another template/scope graph.
//! Dynamic expressions keep the old order because moving a closure changes TS narrowing.

use vize_carton::{FxHashMap, FxHashSet};
use vize_croquis::{BindingType, Scope, ScopeData, analysis::ComponentUsage};
use vize_relief::{ExpressionNode, PropNode, TemplateChildNode};

use super::{component_prop_navigation, context::ComponentPropsContext};
use crate::template_diagnostic_directives::{DirectivePolicy, TemplateDiagnosticDirectives};
use crate::virtual_ts::{VizeSemanticLink, types::VizeMapping};

mod safety;
pub(super) use safety::{
    RelocationSafety, stable_native_listener_flow, stable_render_flow_with_loops,
};

pub(super) fn callback_input_facts(element: &vize_relief::ElementNode<'_>) -> Option<bool> {
    safety::callback_input_facts(element)
}

#[derive(Default)]
pub(crate) struct RootOwnerBuffer {
    pub(crate) diagnostic_ownership:
        crate::virtual_ts::diagnostic_ownership::DiagnosticOwnershipCollector,
    pub(crate) text: crate::virtual_ts::TextBuf,
    pub(crate) mappings: Vec<VizeMapping>,
    pub(crate) diagnostic_mappings: Vec<VizeMapping>,
    pub(crate) semantic_links: Vec<VizeSemanticLink>,
}

impl RootOwnerBuffer {
    pub(super) fn append_to(
        self,
        text: &mut crate::virtual_ts::TextBuf,
        mappings: &mut Vec<VizeMapping>,
        diagnostic_mappings: &mut Vec<VizeMapping>,
        links: &mut Vec<VizeSemanticLink>,
        diagnostic_ownership: Option<
            &crate::virtual_ts::diagnostic_ownership::DiagnosticOwnershipCollector,
        >,
    ) {
        let offset = text.len();
        if let Some(collector) = diagnostic_ownership {
            collector
                .borrow_mut()
                .append_rebased(self.diagnostic_ownership.into_inner(), offset);
        }
        text.push_str(self.text.as_str());
        for (target, rows) in [
            (mappings, self.mappings),
            (diagnostic_mappings, self.diagnostic_mappings),
        ] {
            target.extend(rows.into_iter().map(|mut mapping| {
                mapping.gen_range.start += offset;
                mapping.gen_range.end += offset;
                for span in &mut mapping.sub_spans {
                    span.gen_range.start += offset;
                    span.gen_range.end += offset;
                }
                mapping
            }));
        }
        links.extend(self.semantic_links.into_iter().map(|mut link| {
            link.source_range.start += offset;
            link.source_range.end += offset;
            link.target_range.start += offset;
            link.target_range.end += offset;
            link
        }));
    }
}

/// Inference declarations precede the diagnostic packet, in the same lexical
/// scope. No ignore interval then has to overlap the packet's single EXPECT.
#[derive(Default)]
pub(super) struct RootOwnerPacket {
    pub(super) inference: std::cell::RefCell<RootOwnerBuffer>,
    pub(super) diagnostic: RootOwnerBuffer,
}

impl RootOwnerPacket {
    pub(super) fn append_to(
        self,
        text: &mut crate::virtual_ts::TextBuf,
        mappings: &mut Vec<VizeMapping>,
        diagnostic_mappings: &mut Vec<VizeMapping>,
        links: &mut Vec<VizeSemanticLink>,
        diagnostic_ownership: Option<
            &crate::virtual_ts::diagnostic_ownership::DiagnosticOwnershipCollector,
        >,
    ) {
        self.inference.into_inner().append_to(
            text,
            mappings,
            diagnostic_mappings,
            links,
            diagnostic_ownership,
        );
        self.diagnostic.append_to(
            text,
            mappings,
            diagnostic_mappings,
            links,
            diagnostic_ownership,
        );
    }
}

#[derive(Default)]
pub(super) struct RootOwnerPackets {
    packets: FxHashMap<usize, RootOwnerPacket>,
    /// The exact directive spans used by Croquis when creating handler scopes.
    events: FxHashMap<(u32, u32), usize>,
}

impl RootOwnerPackets {
    pub(super) fn collect(
        ctx: &ComponentPropsContext<'_, '_>,
        usages: &[(usize, &ComponentUsage)],
        script: Option<&str>,
    ) -> Self {
        let mut result = Self::default();
        let Some(root) = ctx.template_ast else {
            return result;
        };
        if !root.source.contains("@vue-expect-error")
            || ctx.legacy_vue2
            || ctx.options.strict_instance_globals
            || ctx.experimental_strict_slot_children
            || !crate::virtual_ts::script_facts::is_script_setup(ctx.summary)
        {
            return result;
        }
        // The source marker is only a cheap activation gate. Exact ownership,
        // precedence and orphan handling come from the shared canonical walk.
        let directives = TemplateDiagnosticDirectives::for_root(root, 0);
        let expected_owners: FxHashSet<_> = directives
            .directives()
            .iter()
            .filter(|directive| directive.policy == DirectivePolicy::Expect)
            .flat_map(|directive| {
                directive
                    .targets
                    .iter()
                    .map(|range| (range.start, range.end))
            })
            .collect();
        if expected_owners.is_empty() || !safety::stable_render_flow(root) {
            return result;
        }
        let by_start: FxHashMap<_, _> = usages
            .iter()
            .map(|&(idx, usage)| (usage.start, (idx, usage)))
            .collect();
        crate::virtual_ts::script_facts::with_bindings(ctx.summary, |bindings| {
            let mut safety = safety::RelocationSafety::new(script, bindings);
            for child in &root.children {
                let TemplateChildNode::Element(element) = child else {
                    continue;
                };
                let Some(&(idx, usage)) = by_start.get(&element.loc.span.start) else {
                    continue;
                };
                if !expected_owners.contains(&(usage.start as usize, usage.end as usize))
                    || usage.end != element.loc.span.end || usage.vif_guard.is_some()
                    || ctx.explicit_generics.alias(usage.start).is_some()
                    || bindings.binding_type(usage.name.as_str()) != Some(BindingType::SetupConst)
                    || usage.props.is_empty()
                    || usage.props.iter().all(|prop| matches!(prop.name.as_str(), "key" | "ref"))
                    || usage.props.iter().any(|prop| prop.name_is_dynamic)
                    || !usage.spread_props.is_empty()
                    || usage.events.is_empty()
                    || usage.events.iter().any(|event| event.name_is_dynamic || event.handler.is_none())
                    || element.props.iter().any(|prop| match prop {
                        PropNode::Attribute(_) => false,
                        PropNode::Directive(directive) => !matches!(directive.name, "on" | "bind")
                            || !matches!(directive.arg.as_ref(), Some(ExpressionNode::Simple(arg)) if arg.is_static),
                    })
                    || usage.slots.iter().any(|slot|
                        component_prop_navigation::slot_navigation_source_range(ctx.template_source, slot)
                            .is_some_and(|range| range.start < usage.start as usize || range.end > usage.end as usize))
                {
                    continue;
                }
                if usage
                    .props
                    .iter()
                    .any(|prop| prop.is_dynamic && !safety.allows(usage.scope_id.as_u32(), prop))
                    || usage.events.iter().any(|event| {
                        event
                            .handler
                            .as_ref()
                            .is_none_or(|handler| !safety.deferred_handler(handler.as_str()))
                    })
                {
                    continue;
                }
                result.packets.insert(idx, RootOwnerPacket::default());
                for event in &usage.events {
                    result.events.insert((event.start, event.end), idx);
                }
            }
        });
        result
    }

    pub(super) fn contains(&self, idx: usize) -> bool {
        self.packets.contains_key(&idx)
    }
    pub(super) fn is_empty(&self) -> bool {
        self.packets.is_empty()
    }
    pub(super) fn get_mut(&mut self, idx: usize) -> Option<&mut RootOwnerPacket> {
        self.packets.get_mut(&idx)
    }
    pub(super) fn for_scope(&mut self, scope: &Scope) -> Option<&mut RootOwnerPacket> {
        if !matches!(scope.data(), ScopeData::EventHandler(_)) {
            return None;
        }
        let idx = self.events.get(&(scope.span.start, scope.span.end))?;
        self.packets.get_mut(idx)
    }
    pub(super) fn remove(&mut self, idx: usize) -> Option<RootOwnerPacket> {
        self.packets.remove(&idx)
    }
}

#[cfg(test)]
mod tests;
