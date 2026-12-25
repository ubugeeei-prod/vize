//! Emit an `@vue-expect-error` owner's checks as one generated interval.
//!
//! TypeScript holds one interval per expectation, and an expectation owns its
//! element's opening tag. The template walk emits a scope's bindings before
//! its listener blocks, a closure-scoped component's prop, event and slot
//! checks in a later replay of that closure, and native attribute names at
//! the template top, so another element's checks can fall between an owner's
//! own. For an owner whose relocation is proven (`plan`), those are emitted
//! right after its own bindings instead: its authored render position, in the
//! same block. Root components keep `root_owner_packets`; everything else
//! keeps its order.

use vize_ast::{ElementNode, RootNode};
use vize_carton::{FxHashMap, FxHashSet, profile};
use vize_semantic::analysis::ComponentUsage;
use vize_semantic::{ScopeId, TemplateExpression};

use super::component_slots::{ComponentSlotCheckMeta, generate_component_slot_checks};
use super::context::{ComponentPropsContext, ScopeGenContext, ScopeMappings};
use super::empty_component_props::{generate_moved_empty_checks, is_empty_props_usage};
use super::root_callback_owners::RootCallbackOwners;
use super::root_owner_packets::{
    RelocationSafety, stable_native_listener_flow, stable_render_flow_with_loops,
};
use crate::template_diagnostic_directives::{DirectivePolicy, TemplateDiagnosticDirectives};
use crate::virtual_ts::component_reference::component_binding_reference;
use crate::virtual_ts::expressions::{
    ComponentPropCheckContext, ExpressionListEmitContext, generate_component_prop_checks,
    generate_expressions_in_enclosing_guard, generate_isolated_interpolations,
    should_isolate_interpolations,
};
use crate::virtual_ts::types::{VirtualTsCheckOptions, VizeMapping};

mod plan;
use plan::{PlanInputs, collect_owners, owned_run, plan_owner};

/// The template streams the plan reads: expressions by scope, the ranges
/// the walk skips, and each loop's re-emitted parent guard.
pub(super) type Streams<'s, 'e> = (
    &'s FxHashMap<u32, Vec<&'e TemplateExpression>>,
    &'s FxHashSet<(u32, u32)>,
    &'s FxHashMap<u32, vize_carton::String>,
);

/// What an owner emits after the last binding of its opening tag.
struct SplicePoint<'a, 'template> {
    end: u32,
    /// A native owner's attribute-name checks (`native_prop_names`).
    names: Option<&'a ElementNode<'template>>,
    /// Listener scopes opened by the owner's tag, in source order.
    scopes: Vec<ScopeId>,
    usage: Option<(usize, &'a ComponentUsage)>,
}

impl SplicePoint<'_, '_> {
    const fn names_only(end: u32) -> Self {
        Self {
            end,
            names: None,
            scopes: Vec::new(),
            usage: None,
        }
    }
}

#[derive(Default)]
pub(super) struct ExpectOwnerSplices<'a, 'template> {
    props: Option<ComponentPropsContext<'a, 'template>>,
    points: FxHashMap<u32, Vec<SplicePoint<'a, 'template>>>,
    scopes: FxHashSet<u32>,
    usages: FxHashSet<usize>,
    stranded: FxHashMap<u32, Vec<&'a ElementNode<'template>>>,
}

/// The owners of the template's `@vue-expect-error` directives, if the
/// template has any and owner splicing is `enabled` for it.
fn expected_owners<'a, 't>(
    root: &'a RootNode<'t>,
    summary: &vize_semantic::Croquis,
    enabled: bool,
) -> Option<Vec<&'a ElementNode<'t>>> {
    if !enabled
        || !root.source.contains("@vue-expect-error")
        || !crate::virtual_ts::script_facts::is_script_setup(summary)
    {
        return None;
    }
    // The marker is a cheap gate; ownership comes from the shared walk.
    let directives = TemplateDiagnosticDirectives::for_root(root, 0);
    let targets: FxHashSet<_> = directives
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
    let mut owners = Vec::new();
    collect_owners(&root.children, &targets, &mut owners);
    (!owners.is_empty()).then_some(owners)
}

/// Expected native owners whose attribute-name checks are emitted at their
/// splice point instead of the template top. `enabled` is `collect`'s gate.
pub(super) fn native_name_owners(
    root: &RootNode<'_>,
    summary: &vize_semantic::Croquis,
    enabled: bool,
    streams: Streams<'_, '_>,
) -> FxHashSet<(u32, u32)> {
    let Some(owners) = expected_owners(root, summary, enabled) else {
        return FxHashSet::default();
    };
    owners
        .into_iter()
        .filter(|element| super::native_prop_names::checks_names(element))
        .map(|element| (element.loc.span.start, element.loc.span.end))
        .filter(|&span| owned_run(summary, streams, span, None).is_some())
        .collect()
}

impl<'a, 'template> ExpectOwnerSplices<'a, 'template> {
    pub(super) fn collect(
        ctx: &ComponentPropsContext<'a, 'template>,
        usages: Option<&[(usize, &'a ComponentUsage)]>,
        streams: Streams<'_, '_>,
        names: &FxHashSet<(u32, u32)>,
        callback_owners: &RootCallbackOwners,
        check_options: VirtualTsCheckOptions,
        script: Option<&str>,
    ) -> Self {
        let mut result = Self::default();
        let Some(root) = ctx.template_ast else {
            return result;
        };
        let enabled = check_options.check_template_bindings
            && !ctx.legacy_vue2
            && !ctx.options.strict_instance_globals
            && !ctx.experimental_strict_slot_children;
        let Some(owners) = expected_owners(root, ctx.summary, enabled) else {
            return result;
        };
        let stable = stable_render_flow_with_loops(root, ctx.summary)
            || stable_native_listener_flow(root, &owners);
        if !stable && names.is_empty() {
            return result;
        }
        let usages: FxHashMap<_, _> = usages
            .unwrap_or_default()
            .iter()
            .map(|&(idx, usage)| (usage.start, (idx, usage)))
            .collect();
        profile!("canon.virtual_ts.expect_splice.collect", {
            crate::virtual_ts::script_facts::with_bindings(ctx.summary, |bindings| {
                let safety = RelocationSafety::new(script, bindings);
                let inputs = PlanInputs {
                    ctx,
                    streams,
                    check_options,
                    safety: &safety,
                };
                for element in owners {
                    let span = (element.loc.span.start, element.loc.span.end);
                    let usage = usages.get(&span.0).copied();
                    let planned = stable
                        .then(|| {
                            plan_owner(&inputs, element, usage, |name| bindings.binding_type(name))
                        })
                        .flatten();
                    let name_owner = names.contains(&span).then_some(element);
                    // Name checks move even where nothing else may.
                    let Some((scope, mut point)) = planned.or_else(|| {
                        let scope = name_owner.and(owned_run(ctx.summary, streams, span, None))?;
                        Some((scope, SplicePoint::names_only(span.1)))
                    }) else {
                        continue;
                    };
                    point.names = name_owner;
                    if callback_owners.has_scope(scope) {
                        result.stranded.entry(scope).or_default().extend(name_owner);
                        continue;
                    }
                    result
                        .scopes
                        .extend(point.scopes.iter().map(|id| id.as_u32()));
                    result.usages.extend(point.usage.map(|(idx, _)| idx));
                    result.points.entry(scope).or_default().push(point);
                }
            });
        });
        for points in result.points.values_mut() {
            points.sort_unstable_by_key(|point| point.end);
        }
        if !result.points.is_empty() {
            result.props = Some(*ctx);
        }
        result
    }

    /// The name checks of owners in `scope` when a root callback owner emits
    /// its stream. A name check reads no binding, so any position keeps it.
    pub(super) fn emit_stranded_names(
        &self,
        ts: &mut crate::virtual_ts::TextBuf,
        mappings: &mut Vec<VizeMapping>,
        (scope, offset): (u32, u32),
    ) {
        for element in self.stranded.get(&scope).into_iter().flatten() {
            super::native_prop_names::emit_element_names(ts, mappings, element, offset);
        }
    }

    pub(super) fn has_scope(&self, scope: u32) -> bool {
        self.points.contains_key(&scope)
    }

    /// A listener scope emitted at its owner's splice point.
    pub(super) fn moves_scope(&self, scope: u32) -> bool {
        self.scopes.contains(&scope)
    }

    /// Closure-scoped usages whose replayed checks moved to their owner.
    pub(super) fn moved_usages(&self) -> &FxHashSet<usize> {
        &self.usages
    }

    /// Emit `scope`'s bindings with each owner's moved checks after its own.
    /// Only called for a [`Self::has_scope`] scope; its stream is ordered.
    pub(super) fn generate_expressions(
        &self,
        ts: &mut crate::virtual_ts::TextBuf,
        mappings: &mut ScopeMappings<'_>,
        ctx: &ScopeGenContext<'_, '_>,
        scope: u32,
        indent: &str,
        enclosing_guard: Option<&str>,
    ) {
        let exprs = ctx
            .expressions_by_scope
            .get(&scope)
            .map_or(&[][..], Vec::as_slice);
        let context = ExpressionListEmitContext::new(
            ctx.skipped_expression_ranges,
            ctx.template_offset,
            indent,
            ctx.checks,
        );
        let access = ctx.template_binding_access;
        // A listener-only owner can divide a giant plain interpolation stream
        // into short slices. Keep the full stream's isolation decision so those
        // slices cannot flatten thousands of reads into the setup flow graph.
        let isolate = enclosing_guard.is_none() && should_isolate_interpolations(exprs, &context);
        let emit = |ts: &mut _, mappings: &mut _, slice: &[&TemplateExpression]| {
            if isolate {
                generate_isolated_interpolations(ts, mappings, slice, access, &context);
            } else {
                generate_expressions_in_enclosing_guard(
                    ts,
                    mappings,
                    slice,
                    access,
                    &context,
                    enclosing_guard,
                );
            }
        };
        let mut first = 0;
        for point in self.points.get(&scope).into_iter().flatten() {
            // A shared guard is stripped from the whole list at once; owners
            // are unguarded, so a guarded list keeps them after it.
            let end = if enclosing_guard.is_some() {
                exprs.len()
            } else {
                exprs.partition_point(|expr| expr.start < point.end)
            }
            .max(first);
            if let Some(before) = exprs.get(first..end) {
                emit(ts, mappings, before);
            }
            first = end;
            self.emit_point(ts, mappings, ctx, point, indent);
        }
        if let Some(after) = exprs.get(first..) {
            emit(ts, mappings, after);
        }
    }

    fn emit_point(
        &self,
        ts: &mut crate::virtual_ts::TextBuf,
        mappings: &mut ScopeMappings<'_>,
        ctx: &ScopeGenContext<'_, '_>,
        point: &SplicePoint<'_, '_>,
        indent: &str,
    ) {
        if let Some(element) = point.names {
            super::native_prop_names::emit_element_names(
                ts,
                mappings.navigation,
                element,
                ctx.template_offset,
            );
        }
        for &moved in &point.scopes {
            if let Some(scope) = ctx.summary.scopes.get_scope(moved) {
                super::node::generate_scope_node(ts, mappings, ctx, scope, indent);
            }
        }
        if let (Some((idx, usage)), Some(props)) = (point.usage, self.props.as_ref()) {
            // The replay's order: event references, then the usage's checks.
            super::component_event_navigation::emit_moved_usage_event_references(
                ts,
                mappings.navigation,
                props,
                (idx, usage),
                indent,
            );
            if is_empty_props_usage(usage) {
                generate_moved_empty_checks(ts, mappings.navigation, props, (idx, usage), indent);
            } else {
                emit_usage_checks(ts, mappings.navigation, props, idx, usage, indent);
            }
        }
    }
}

/// The closure replay's usages by scope. A moved usage's replayed checks
/// already follow its own bindings in the template pass.
pub(super) fn replayed_by_scope<'u>(
    usages: &[(usize, &'u ComponentUsage)],
    moved: &FxHashSet<usize>,
) -> FxHashMap<u32, Vec<(usize, &'u ComponentUsage)>> {
    let mut by_scope: FxHashMap<u32, Vec<_>> = FxHashMap::default();
    for &(idx, usage) in usages.iter().filter(|(idx, _)| !moved.contains(idx)) {
        let scope = usage.scope_id.as_u32();
        by_scope.entry(scope).or_default().push((idx, usage));
    }
    by_scope
}

/// The per-usage body of the closure replay (`generate_scope_checks`).
fn emit_usage_checks(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut Vec<VizeMapping>,
    ctx: &ComponentPropsContext<'_, '_>,
    idx: usize,
    usage: &ComponentUsage,
    indent: &str,
) {
    let component_ref = ctx.explicit_generics.usage_reference(
        usage.start,
        component_binding_reference(
            ctx.summary,
            ctx.options,
            ctx.syntactic_type_only_imported_names,
            usage.name.as_str(),
        ),
    );
    let mut check_context = ComponentPropCheckContext::new(
        ts,
        mappings,
        ctx.template_binding_access,
        ctx.source_context(),
        indent,
    )
    .strict_v_model(ctx.strict_v_model)
    .gated_model_inference(ctx.gated_model_inference)
    .typed_fallthrough_values(ctx.typed_fallthrough_values)
    .hoist_shared_preamble(ctx.hoist_shared_preamble);
    generate_component_prop_checks(&mut check_context, usage, idx, component_ref.as_str());
    generate_component_slot_checks(
        &mut check_context,
        usage,
        idx,
        component_ref.as_str(),
        ComponentSlotCheckMeta {
            summary: ctx.summary,
            options: ctx.options,
            syntactic_type_only_imported_names: ctx.syntactic_type_only_imported_names,
            template_ast: ctx.template_ast,
            experimental_strict_slot_children: ctx.experimental_strict_slot_children,
        },
    );
}
