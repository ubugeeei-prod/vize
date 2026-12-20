//! Scope-aware component props type checks, including recursion into nested
//! v-for/v-slot closure scopes.

mod bindings;
mod closure_scopes;
mod duplicate_listeners;
mod dynamic_reference;
mod legacy_scalars;
mod shared_contracts;
pub(super) use bindings::{
    collect_checkable_usages, component_name_matches_external_template_binding,
    component_usage_has_checkable_binding, has_script_binding,
};
pub(super) use closure_scopes::generate_closure_component_props_recursive;
pub(super) use closure_scopes::recurse_child_closure_scopes;
use duplicate_listeners::append_duplicate_listener_checks;
pub(super) use dynamic_reference::{named_dynamic_navigation_reference, named_dynamic_reference};
use shared_contracts::{SharedComponentContract, prop_alias_share, shared_component_contracts};
use vize_carton::{FxHashMap, FxHashSet, String, append, profile};
use vize_croquis::{ScopeData, ScopeKind, analysis::ComponentUsage};

use crate::virtual_ts::VizeSemanticLink;
use crate::virtual_ts::component_reference::component_binding_reference;
use crate::virtual_ts::expressions::constructor_instance;
use crate::virtual_ts::expressions::{ComponentPropCheckContext, generate_component_prop_checks};
use crate::virtual_ts::helpers::to_safe_identifier_fragment;
use crate::virtual_ts::types::VizeMapping;

use super::component_prop_checker::{
    append_per_prop_aliases, append_prop_check_helpers, append_prop_checker_alias,
    usage_needs_per_prop_aliases,
};
use super::component_prop_navigation;
use super::component_slots::{
    ComponentSlotCheckMeta, append_component_slot_check_helpers, generate_component_slot_checks,
};
use super::context::{ComponentPropsContext, VForPropsContext};
use super::empty_component_props::{generate_empty_root_checks, is_empty_props_usage};
use super::root_callback_owners::RootCallbackOwners;
use super::root_owner_packets::RootOwnerPackets;
use super::vif_guard::common_vif_guard_prefix_for_guards_outside_v_for;

/// Generate component props type checks (scope-aware).
/// Type declarations are at template level, value checks are in their scope.
pub(super) fn generate_component_props(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut Vec<VizeMapping>,
    diagnostic_mappings: &mut Vec<VizeMapping>,
    semantic_links: &mut Vec<VizeSemanticLink>,
    ctx: &ComponentPropsContext<'_, '_>,
    checkable_usages: &[(usize, &ComponentUsage)],
    owners: (
        &mut RootOwnerPackets,
        &RootCallbackOwners,
        &FxHashSet<usize>,
    ),
) {
    let (root_packets, callback_owners, spliced) = owners;
    let summary = ctx.summary;
    // Original eligibility/callback ownership remains untouched. The opt-in
    // supplementary rows only add previously un-emitted scalar assignments.
    let original_usages = checkable_usages;
    let supplemental = legacy_scalars::collect(ctx, original_usages);
    let combined_usages;
    let checkable_usages = if let Some(extra) = supplemental.as_ref() {
        combined_usages = original_usages
            .iter()
            .copied()
            .chain(extra.rows.iter().map(|(idx, usage)| (*idx, usage)))
            .collect::<Vec<_>>();
        &combined_usages
    } else {
        original_usages
    };
    let scalar_callbacks = supplemental.as_ref().map(|extra| &extra.callbacks);
    if checkable_usages.is_empty() {
        return;
    }

    let components_by_scope =
        super::expect_owner_splices::replayed_by_scope(checkable_usages, spliced);

    ts.push_str("\n  // Component props type declarations\n");

    if !original_usages.is_empty() {
        // Generic children expose `__vizeCheck<T>(props)`; fallback contextual
        // typing is limited to inline function props to avoid duplicate errors.
        append_prop_check_helpers(ts, original_usages, ctx);
        append_component_slot_check_helpers(
            ts,
            ctx.experimental_strict_slot_children,
            ctx.hoist_shared_preamble,
        );
    }

    let shared_contracts = shared_component_contracts(ctx, original_usages);

    // A usage whose component only its scope can see declares it there.
    let root_declared = |idx: usize, usage: &ComponentUsage| {
        !root_packets.contains(idx) && !ctx.dynamic_aliases.is_scoped(usage.start)
    };
    for &(idx, usage) in checkable_usages {
        if let Some(callbacks) = scalar_callbacks.and_then(|rows| rows.get(&usage.start)) {
            legacy_scalars::append_aliases(ts, ctx, idx, usage, callbacks);
        } else if root_declared(idx, usage) {
            generate_usage_declarations(ts, mappings, ctx, &shared_contracts, idx, usage);
        }
    }
    let root_navigation_usages;
    let navigation_usages = if original_usages
        .iter()
        .all(|&(idx, usage)| root_declared(idx, usage))
    {
        original_usages
    } else {
        root_navigation_usages = original_usages
            .iter()
            .copied()
            .filter(|&(idx, usage)| root_declared(idx, usage))
            .collect::<Vec<_>>();
        &root_navigation_usages
    };

    component_prop_navigation::emit_references(
        ts,
        mappings,
        semantic_links,
        ctx,
        navigation_usages,
    );

    // Collect all scopes whose component checks need a replayed environment.
    let closure_scope_ids: FxHashSet<u32> = summary
        .scopes
        .iter()
        .filter(|s| {
            matches!(
                s.kind,
                ScopeKind::VFor | ScopeKind::VSlot | ScopeKind::VMatch | ScopeKind::VWhen
            )
        })
        .map(|s| s.id.as_u32())
        .collect();

    // Nested closure scopes are replayed recursively from their root.
    let root_closure_scope_ids: FxHashSet<u32> = summary
        .scopes
        .iter()
        .filter(|s| {
            matches!(
                s.kind,
                ScopeKind::VFor | ScopeKind::VSlot | ScopeKind::VMatch | ScopeKind::VWhen
            ) && s.parent().is_none_or(|pid| {
                // O(1) arena lookup of the parent scope rather than a
                // linear find per scope (was O(n^2) over the arena).
                summary.scopes.get_scope(pid).is_none_or(|p| {
                    !matches!(
                        p.kind,
                        ScopeKind::VFor | ScopeKind::VSlot | ScopeKind::VMatch | ScopeKind::VWhen
                    )
                })
            })
        })
        .map(|s| s.id.as_u32())
        .collect();

    let vfor_enclosing_guards: FxHashMap<u32, String> = summary
        .scopes
        .iter()
        .filter(|scope| matches!(scope.kind, ScopeKind::VFor))
        .filter_map(|scope| {
            let scope_id = scope.id.as_u32();
            let ScopeData::VFor(data) = scope.data() else {
                return None;
            };
            ctx.vfor_enclosing_guards
                .get(&scope_id)
                .map(|guard| (scope_id, guard.clone()))
                .or_else(|| {
                    let usages = components_by_scope.get(&scope_id)?;
                    let mut guards = Vec::new();
                    for (_, usage) in usages {
                        guards.push(usage.vif_guard.as_ref()?.as_str());
                    }
                    common_vif_guard_prefix_for_guards_outside_v_for(guards.as_slice(), data)
                        .map(|guard| (scope_id, guard))
                })
        })
        .collect();

    ts.push_str("\n  // Component props value checks (template scope)\n");
    for &(idx, usage) in checkable_usages {
        if closure_scope_ids.contains(&usage.scope_id.as_u32()) {
            continue; // Emitted inside the replayed closure scope.
        }
        if is_empty_props_usage(usage) {
            continue;
        }
        if let Some(callbacks) = scalar_callbacks.and_then(|rows| rows.get(&usage.start)) {
            legacy_scalars::generate_root_checks(ts, mappings, ctx, idx, usage, callbacks);
        } else if !root_packets.contains(idx) && !callback_owners.contains(idx) {
            generate_root_usage_checks(ts, mappings, ctx, idx, usage, false);
        }
    }

    generate_empty_root_checks(ts, mappings, ctx, checkable_usages, &closure_scope_ids);

    let scoped_usage_declarations = ScopedUsageDeclarations {
        ctx: *ctx,
        shared_contracts: &shared_contracts,
        semantic_links: std::cell::RefCell::default(),
    };
    for scope in summary.scopes.iter() {
        // Only process root closure scopes; nested ones are handled recursively
        if !root_closure_scope_ids.contains(&scope.id.as_u32()) {
            continue;
        }
        let props_ctx = VForPropsContext {
            legacy_scalar_callbacks: scalar_callbacks,
            component_binding_check: ctx.component_binding_check,
            summary,
            options: ctx.options,
            template_ast: ctx.template_ast,
            components_by_scope: &components_by_scope,
            children_map: ctx.children_map,
            vfor_enclosing_guards: &vfor_enclosing_guards,
            template_binding_access: ctx.template_binding_access,
            syntactic_type_only_imported_names: ctx.syntactic_type_only_imported_names,
            source_context: ctx.source_context(),
            preserve_event_navigation: ctx.preserve_event_navigation,
            omit_navigation_references: ctx.omit_navigation_references,
            check_unknown_events: ctx.check_unknown_events,
            event_navigation_element_access: ctx.event_navigation_element_access,
            fallthrough_listener_events: ctx.fallthrough_listener_events,
            strict_v_model: ctx.strict_v_model,
            gated_model_inference: ctx.gated_model_inference,
            typed_fallthrough_values: ctx.typed_fallthrough_values,
            hoist_shared_preamble: ctx.hoist_shared_preamble,
            experimental_strict_slot_children: ctx.experimental_strict_slot_children,
            explicit_generics: ctx.explicit_generics,
            dynamic_aliases: ctx.dynamic_aliases,
            scoped_usage_declarations: &scoped_usage_declarations,
        };
        profile!(
            "canon.virtual_ts.closure_component_props",
            generate_closure_component_props_recursive(ts, mappings, &props_ctx, scope, "  ")
        );
    }
    semantic_links.extend(scoped_usage_declarations.semantic_links.into_inner());
    for &(idx, usage) in checkable_usages {
        if let Some(mut packet) = root_packets.remove(idx) {
            let packet_ctx = ComponentPropsContext {
                inference_prelude: Some(&packet.inference),
                diagnostic_ownership: ctx
                    .diagnostic_ownership
                    .map(|_| &packet.diagnostic.diagnostic_ownership),
                ..*ctx
            };
            generate_usage_declarations(
                &mut packet.diagnostic.text,
                &mut packet.diagnostic.mappings,
                &packet_ctx,
                &shared_contracts,
                idx,
                usage,
            );
            component_prop_navigation::emit_usage_references(
                &mut packet.diagnostic.text,
                &mut packet.diagnostic.mappings,
                &mut packet.diagnostic.semantic_links,
                &packet_ctx,
                idx,
                usage,
            );
            generate_root_usage_checks(
                &mut packet.diagnostic.text,
                &mut packet.diagnostic.mappings,
                &packet_ctx,
                idx,
                usage,
                false,
            );
            packet.append_to(
                ts,
                mappings,
                diagnostic_mappings,
                semantic_links,
                ctx.diagnostic_ownership,
            );
        }
    }
}

/// What a scoped usage's declarations need inside the replayed scope.
pub(in crate::virtual_ts::scope) struct ScopedUsageDeclarations<'a, 'template> {
    ctx: ComponentPropsContext<'a, 'template>,
    shared_contracts: &'a FxHashMap<usize, SharedComponentContract>,
    semantic_links: std::cell::RefCell<Vec<VizeSemanticLink>>,
}

/// Declare the contracts of `usages` whose component only this scope can
/// see, where their checks run.
pub(in crate::virtual_ts::scope) fn emit_scoped_usage_declarations(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut Vec<VizeMapping>,
    ctx: &VForPropsContext<'_, '_>,
    usages: &[(usize, &ComponentUsage)],
) {
    let declarations = ctx.scoped_usage_declarations;
    for &(idx, usage) in usages {
        if !ctx.dynamic_aliases.is_scoped(usage.start) {
            continue;
        }
        generate_usage_declarations(
            ts,
            mappings,
            &declarations.ctx,
            declarations.shared_contracts,
            idx,
            usage,
        );
        component_prop_navigation::emit_usage_references(
            ts,
            mappings,
            &mut declarations.semantic_links.borrow_mut(),
            &declarations.ctx,
            idx,
            usage,
        );
    }
}

/// A dotted tag can name a member of just one arm of a union. Only a
/// guard mentioning its root can narrow that lookup.
pub(super) fn component_member_guard(usage: &ComponentUsage) -> Option<&str> {
    let guard = usage.vif_guard.as_ref()?.as_str();
    let root = crate::virtual_ts::component_reference::dotted_component_root(usage.name.as_str())?;
    vize_croquis::drawer::extract_identifiers_oxc(guard)
        .iter()
        .any(|name| name.as_str() == root)
        .then_some(guard)
}

fn generate_usage_declarations(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut Vec<VizeMapping>,
    ctx: &ComponentPropsContext<'_, '_>,
    shared_contracts: &FxHashMap<usize, SharedComponentContract>,
    idx: usize,
    usage: &ComponentUsage,
) {
    let summary = ctx.summary;
    let named_dynamic = named_dynamic_reference(ctx, usage);
    // Among admitted legacy usages, a non-script/non-dynamic reference is an
    // explicit external binding. Only this validation view keeps loose attrs;
    // it does not widen the actual component or its known property values.
    let loose_legacy_attrs = ctx.legacy_vue2
        && named_dynamic.is_none()
        && crate::virtual_ts::script_facts::with_bindings(summary, |bindings| {
            !bindings::has_script_binding(bindings, usage)
        });
    let component_ref = ctx.explicit_generics.usage_reference(
        usage.start,
        named_dynamic.unwrap_or_else(|| {
            component_binding_reference(
                summary,
                ctx.options,
                ctx.syntactic_type_only_imported_names,
                usage.name.as_str(),
            )
        }),
    );
    // A type query on the original path would read the unguarded union.
    // Capture the value in the same branch as the authored tag instead.
    let component_ref = if let Some(guard) = component_member_guard(usage) {
        let alias = vize_carton::cstr!("__vize_guarded_component_{idx}");
        append!(*ts, "  const {alias} = (() => {{\n");
        super::vif_guard::append_ignored_vif_guard_open(ts, "    ", guard, "Component inference");
        append!(
            *ts,
            "      return {component_ref};\n    }}\n    return undefined as never;\n  }})();\n"
        );
        alias
    } else {
        component_ref
    };
    let component_type_name = to_safe_identifier_fragment(usage.name.as_str());

    let src_start = (ctx.template_offset + usage.start) as usize;
    let src_end = (ctx.template_offset + usage.end) as usize;
    vize_l0::emit_ts!(ts, "  // @vize-map: component -> {src_start}:{src_end}\n",);
    // Prefer the modern static raw-props identity while retaining the
    // instance marker for declarations emitted before #4034.
    vize_l0::emit_ts!(ts, "  type __{component_type_name}_Props_{idx} = ",);
    let shared = shared_contracts.get(&idx);
    if let Some(shared) = shared.filter(|shared| shared.canonical_idx != idx) {
        append!(
            *ts,
            "__{component_type_name}_Props_{};\n",
            shared.canonical_idx,
        );
    } else {
        let pair = constructor_instance::root_slot_scope(
            &summary.scopes,
            usage,
            ctx.hoist_shared_preamble,
        )
        .map(|scope| {
            constructor_instance::instance_pair_name(
                vize_carton::cstr!("__vize_slot_host_{}", scope.id.as_u32()).as_str(),
                &summary.scopes,
            )
        });
        constructor_instance::append_usage_props(
            ts,
            component_ref.as_str(),
            pair.as_deref(),
            ctx.hoist_shared_preamble,
        );
    }

    // Generic functional prop-checker for this component (#775).
    append_prop_checker_alias(
        ts,
        usage,
        component_type_name.as_str(),
        component_ref.as_str(),
        idx,
        (
            ctx.relaxed_required_usage_starts.contains(&usage.start),
            ctx.hoist_shared_preamble,
            loose_legacy_attrs,
        ),
        (
            shared
                .filter(|shared| shared.canonical_idx != idx)
                .map(|shared| shared.canonical_idx),
            shared.is_some_and(|shared| shared.needs_value_props),
            (ctx.typed_fallthrough_values && !usage.spread_props.is_empty())
                || (ctx.strict_v_model
                    && usage.props.iter().any(|prop| {
                        prop.value.is_some()
                            && crate::virtual_ts::expressions::model_update::is_model_prop(
                                usage, prop,
                            )
                    })),
        ),
    );

    append_per_prop_aliases(
        ts,
        usage,
        component_type_name.as_str(),
        idx,
        prop_alias_share(summary, idx, ctx.hoist_shared_preamble, shared),
    );
    append_duplicate_listener_checks(ts, mappings, ctx, usage);
}

pub(super) fn generate_root_usage_checks(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut Vec<VizeMapping>,
    ctx: &ComponentPropsContext<'_, '_>,
    idx: usize,
    usage: &ComponentUsage,
    protect_callbacks: bool,
) {
    let summary = ctx.summary;
    let slot_check_meta = ComponentSlotCheckMeta {
        summary,
        options: ctx.options,
        syntactic_type_only_imported_names: ctx.syntactic_type_only_imported_names,
        template_ast: ctx.template_ast,
        experimental_strict_slot_children: ctx.experimental_strict_slot_children,
    };
    let component_ref = ctx.explicit_generics.usage_reference(
        usage.start,
        component_binding_reference(
            summary,
            ctx.options,
            ctx.syntactic_type_only_imported_names,
            usage.name.as_str(),
        ),
    );
    profile!("canon.virtual_ts.component_prop_checks", {
        let mut check_context = ComponentPropCheckContext::new(
            ts,
            mappings,
            ctx.template_binding_access,
            ctx.source_context()
                .with_callback_primary_protection(protect_callbacks),
            "  ",
        )
        .strict_v_model(ctx.strict_v_model)
        .gated_model_inference(ctx.gated_model_inference)
        .typed_fallthrough_values(ctx.typed_fallthrough_values)
        .relaxed_required(ctx.relaxed_required_usage_starts.contains(&usage.start))
        .hoist_shared_preamble(ctx.hoist_shared_preamble);
        check_context.inference_prelude = ctx.inference_prelude;
        generate_component_prop_checks(&mut check_context, usage, idx, component_ref.as_str())
    });
    profile!("canon.virtual_ts.component_slot_checks", {
        let mut check_context = ComponentPropCheckContext::new(
            ts,
            mappings,
            ctx.template_binding_access,
            ctx.source_context(),
            "  ",
        )
        .hoist_shared_preamble(ctx.hoist_shared_preamble);
        generate_component_slot_checks(
            &mut check_context,
            usage,
            idx,
            component_ref.as_str(),
            slot_check_meta,
        )
    });
}
