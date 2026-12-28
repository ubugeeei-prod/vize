use crate::virtual_ts::scope::ScopeMappings;
use crate::virtual_ts::template_binding_access::TemplateBindingAccess;
use vize_carton::{FxHashMap, FxHashSet, String, profile};
use vize_semantic::{Croquis, ScopeId, ScopeKind};

use crate::virtual_ts::VizeSemanticLink;
use crate::virtual_ts::component_reference::component_binding_reference;
use crate::virtual_ts::expressions::{ExpressionListEmitContext, TemplateValueCheckTables};

use super::component_event_navigation::emit_event_references;
use super::component_prop_expressions::collect_component_prop_expression_ranges;
use super::component_props::{collect_checkable_usages, generate_component_props};
use super::context::{ComponentPropsContext, ScopeGenContext, ScopeGenerationOptions};
use super::expect_owner_splices::ExpectOwnerSplices;
use super::explicit_generics::ExplicitGenerics;
use super::globals::{generate_instance_global_refs, generate_undefined_refs};
pub(super) use super::node::generate_scope_node;
use super::root_callback_owners::RootCallbackOwners;
use super::root_owner_packets::RootOwnerPackets;
use super::slot_outlet_props::{SlotOutletChecks, generate_scope_slot_outlet_checks};
use super::vif_guard::common_vif_guard_prefix_outside_v_for_scope;

pub(super) fn emit_scope_closures(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut ScopeMappings<'_>,
    semantic_links: &mut Vec<VizeSemanticLink>,
    summary: &Croquis,
    template_binding_access: &TemplateBindingAccess,
    template_offset: u32,
    options: (
        ScopeGenerationOptions<'_, '_>,
        bool,
        Option<&vize_semantic::script_parser::ScriptParses<'_>>,
    ),
) {
    let (options, pack_root_owners, parses) = options;
    super::component_events::reset_emit_resolvers();
    super::component_events::reset_untyped_listeners();
    crate::virtual_ts::expressions::reset_binding_reads();
    super::component_slots::reset_slot_contracts();
    let check_options = options.check_options;
    let virtual_ts_options = options.virtual_ts_options;
    let check_tables = TemplateValueCheckTables::collect(summary, &options);
    let checks = check_tables.as_checks(options.template_ast.map(|root| root.source));
    check_tables.emit_valueless_directives(ts, mappings, template_offset);

    let expressions_by_scope: FxHashMap<u32, Vec<_>> =
        profile!("canon.virtual_ts.group_template_expressions", {
            super::listener_values::group_expressions(
                summary,
                check_options.check_template_bindings && check_options.check_event_handlers(),
            )
        });
    let slot_outlets = if check_options.check_props {
        profile!("canon.virtual_ts.collect_slot_outlets", {
            SlotOutletChecks::collect(summary, options.template_ast, options.generic_parameters)
        })
    } else {
        SlotOutletChecks::default()
    };
    let expression_plan = profile!("canon.virtual_ts.component_prop_expression_ranges", {
        collect_component_prop_expression_ranges(
            summary,
            &options,
            (&slot_outlets, template_binding_access),
        )
    });
    let skipped_expression_ranges = expression_plan.skipped;
    let vfor_enclosing_guards: FxHashMap<u32, String> =
        profile!("canon.virtual_ts.vfor_enclosing_guards", {
            if !check_options.check_template_bindings {
                FxHashMap::default()
            } else {
                summary
                    .scopes
                    .iter()
                    .filter(|scope| matches!(scope.kind, ScopeKind::VFor))
                    .filter_map(|scope| {
                        let scope_id = scope.id.as_u32();
                        expressions_by_scope
                            .get(&scope_id)
                            .and_then(|exprs| {
                                common_vif_guard_prefix_outside_v_for_scope(exprs, scope)
                            })
                            .map(|guard| (scope_id, guard))
                    })
                    .collect()
            }
        });
    let streams = (
        &expressions_by_scope,
        &skipped_expression_ranges,
        &vfor_enclosing_guards,
    );
    let mut moved_names = FxHashSet::default();
    if check_options.check_props
        && check_options.check_unknown_props
        && !options.legacy_vue2
        && let Some(root) = options.template_ast
    {
        let enabled = pack_root_owners
            && check_options.check_template_bindings
            && !virtual_ts_options.strict_instance_globals
            && !options.experimental_strict_slot_children;
        moved_names =
            super::expect_owner_splices::native_name_owners(root, summary, enabled, streams);
        let target = check_options.accepts_vue3_intrinsic_attrs();
        super::native_prop_names::emit(
            ts,
            mappings,
            root,
            template_offset,
            (target, &moved_names),
            (summary, options.script_content, parses),
        );
    }
    let dynamic_aliases = super::dynamic_component::DynamicComponentAliases::collect(
        summary,
        options.template_ast,
        options
            .generic_parameters
            .is_some_and(|generics| !generics.parameters.is_empty()),
    );
    dynamic_aliases.emit_root(ts);
    let template_source = options.template_ast.map(|root| root.source);
    let explicit_generics = ExplicitGenerics::collect(summary, template_source);
    explicit_generics.emit(
        ts,
        mappings,
        summary,
        template_source,
        (template_offset, &dynamic_aliases),
        |name| {
            component_binding_reference(
                summary,
                virtual_ts_options,
                options.syntactic_type_only_imported_names,
                name,
            )
        },
    );

    let event_inference_usages = std::cell::RefCell::new(FxHashSet::default());
    let event_contracts = std::cell::RefCell::new(FxHashMap::default());
    slot_outlets.emit_helpers(ts);
    let checks = checks
        .with_diagnostic_ownership(options.diagnostic_ownership, &expression_plan.owners)
        .with_slot_condition_reads(slot_outlets.condition_reads());

    let children_map: FxHashMap<u32, Vec<ScopeId>> =
        profile!("canon.virtual_ts.build_scope_tree", {
            let mut children_map: FxHashMap<u32, Vec<ScopeId>> = FxHashMap::default();
            for scope in summary.scopes.iter() {
                if let Some(parent_id) = scope.parent() {
                    children_map
                        .entry(parent_id.as_u32())
                        .or_default()
                        .push(scope.id);
                }
            }
            children_map
        });

    let nested_scope_ids: FxHashSet<ScopeId> =
        profile!("canon.virtual_ts.collect_nested_scope_ids", {
            summary
                .scopes
                .iter()
                .filter(|scope| {
                    scope.parent().is_some_and(|pid| {
                        summary.scopes.get_scope(pid).is_some_and(|parent| {
                            matches!(
                                parent.kind,
                                ScopeKind::VFor
                                    | ScopeKind::VSlot
                                    | ScopeKind::VMatch
                                    | ScopeKind::VWhen
                            )
                        })
                    })
                })
                .map(|scope| scope.id)
                .collect()
        });

    if check_options.check_template_bindings {
        profile!(
            "canon.virtual_ts.instance_global_refs",
            generate_instance_global_refs(ts, mappings, summary, template_offset, &options)
        );
    }
    // Under `checkRequiredFallthroughAttributes` the fallthrough root's
    // required props are forwarded to this component's parent, so the root
    // usage must not also demand them here.
    let relaxed_required_usage_starts: FxHashSet<u32> = if check_options.fallthrough_attributes
        && check_options.check_required_fallthrough_attributes
        && !options.legacy_vue2
    {
        crate::virtual_ts::generator::fallthrough_component_root_starts(
            summary,
            options.template_ast,
            check_options,
        )
        .into_iter()
        .collect()
    } else {
        FxHashSet::default()
    };
    let props_ctx = ComponentPropsContext {
        inference_prelude: None,
        diagnostic_ownership: options.diagnostic_ownership,
        summary,
        model_modifiers: checks.model_modifiers,
        template_ast: options.template_ast,
        template_source: options.template_ast.map(|root| root.source),
        children_map: &children_map,
        vfor_enclosing_guards: &vfor_enclosing_guards,
        template_binding_access,
        syntactic_type_only_imported_names: options.syntactic_type_only_imported_names,
        template_offset,
        options: virtual_ts_options,
        hoist_shared_preamble: options.hoist_shared_preamble,
        preserve_event_navigation: options.preserve_event_navigation,
        omit_navigation_references: options.omit_navigation_references,
        type_only_slot_references: options.omit_navigation_references
            && options
                .generic_parameters
                .is_none_or(|generic| generic.parameters.is_empty()),
        check_unknown_events: check_options.check_unknown_events && check_options.check_emits,
        event_navigation_element_access: check_options.no_property_access_from_index_signature,
        fallthrough_listener_events: !options.legacy_vue2
            && check_options.infers_fallthrough_attributes(),
        strict_v_model: check_options.strict_v_model && check_options.check_emits,
        gated_model_inference: super::component_events::gates_inference(
            options
                .generic_parameters
                .is_some_and(|generic| !generic.parameters.is_empty()),
            options.legacy_vue2,
        ),
        component_binding_check: options.component_binding_check,
        legacy_vue2: options.legacy_vue2,
        check_unknown_props: check_options.check_unknown_props,
        check_unknown_fallthrough_props: check_options.check_unknown_fallthrough_props,
        typed_fallthrough_values: check_options.fallthrough_attributes
            || check_options.check_unknown_props,
        strict_component_attrs: check_options.strict_component_attrs(),
        experimental_strict_slot_children: options.experimental_strict_slot_children,
        relaxed_required_usage_starts: &relaxed_required_usage_starts,
        explicit_generics: &explicit_generics,
        dynamic_aliases: &dynamic_aliases,
        unchecked_prop_values: check_options.unchecked_prop_values,
    };
    let owned_usages = check_options
        .check_props
        .then(|| collect_checkable_usages(&props_ctx));
    let usages = owned_usages.as_ref().map(|rows| {
        rows.iter()
            .map(|(index, usage)| (*index, usage))
            .collect::<Vec<_>>()
    });
    let mut root_packets = if pack_root_owners {
        usages
            .as_ref()
            .map_or_else(RootOwnerPackets::default, |usages| {
                RootOwnerPackets::collect(&props_ctx, usages, options.script_content)
            })
    } else {
        RootOwnerPackets::default()
    };
    let mut callback_owners = if check_options.check_template_bindings {
        usages
            .as_ref()
            .map_or_else(RootCallbackOwners::default, |usages| {
                profile!("canon.virtual_ts.root_callback.collect", {
                    RootCallbackOwners::collect(
                        &props_ctx,
                        usages,
                        &root_packets,
                        &expressions_by_scope,
                    )
                })
            })
    } else {
        RootCallbackOwners::default()
    };
    let expect_splices = if pack_root_owners {
        ExpectOwnerSplices::collect(
            &props_ctx,
            usages.as_deref(),
            streams,
            &moved_names,
            &callback_owners,
            check_options,
            options.script_content,
        )
    } else {
        ExpectOwnerSplices::default()
    };
    if let Some(usages) = &usages {
        if root_packets.is_empty() {
            emit_event_references(ts, mappings, &props_ctx, usages);
        } else {
            for &usage in usages {
                if let Some(packet) = root_packets.get_mut(usage.0) {
                    let packet_ctx = ComponentPropsContext {
                        inference_prelude: Some(&packet.inference),
                        diagnostic_ownership: options
                            .diagnostic_ownership
                            .map(|_| &packet.diagnostic.diagnostic_ownership),
                        ..props_ctx
                    };
                    emit_event_references(
                        &mut packet.diagnostic.text,
                        &mut packet.diagnostic.mappings,
                        &packet_ctx,
                        &[usage],
                    );
                } else {
                    emit_event_references(ts, mappings, &props_ctx, &[usage]);
                }
            }
        }
    }
    for scope in summary.scopes.iter() {
        let scope_id = scope.id.as_u32();
        let ctx = ScopeGenContext {
            component_binding_check: options.component_binding_check,
            inference_prelude: None,
            summary,
            virtual_ts_options,
            expressions_by_scope: &expressions_by_scope,
            skipped_expression_ranges: &skipped_expression_ranges,
            children_map: &children_map,
            slot_outlets: &slot_outlets,
            template_binding_access,
            syntactic_type_only_imported_names: options.syntactic_type_only_imported_names,
            checks,
            template_ast: options.template_ast,
            template_source: options.template_ast.map(|root| root.source),
            template_offset,
            check_options,
            legacy_vue2: options.legacy_vue2,
            hoist_shared_preamble: options.hoist_shared_preamble,
            share_listener_relations: options.share_listener_relations,
            generic_component: options
                .generic_parameters
                .is_some_and(|generic| !generic.parameters.is_empty()),
            explicit_generics: &explicit_generics,
            dynamic_aliases: &dynamic_aliases,
            event_inference_usages: &event_inference_usages,
            event_contracts: &event_contracts,
            expect_splices: &expect_splices,
        };

        if nested_scope_ids.contains(&scope.id) || expect_splices.moves_scope(scope_id) {
            continue;
        }

        if matches!(
            scope.kind,
            ScopeKind::JsGlobalUniversal
                | ScopeKind::JsGlobalBrowser
                | ScopeKind::JsGlobalNode
                | ScopeKind::VueGlobal
        ) || callback_owners.has_scope(scope_id)
        {
            expect_splices.emit_stranded_names(ts, mappings, (scope_id, template_offset));
            if expect_splices.has_scope(scope_id) {
                expect_splices.generate_expressions(ts, mappings, &ctx, scope_id, "  ", None);
            } else if let Some(exprs) = expressions_by_scope.get(&scope_id)
                && check_options.check_template_bindings
            {
                callback_owners.generate_expressions(
                    ts,
                    mappings,
                    semantic_links,
                    options.diagnostic_ownership,
                    scope_id,
                    exprs,
                    template_binding_access,
                    &ExpressionListEmitContext::new(
                        &skipped_expression_ranges,
                        template_offset,
                        "  ",
                        checks,
                    ),
                );
            }
            generate_scope_slot_outlet_checks(ts, mappings, scope_id, &ctx, "  ");
            continue;
        }
        profile!("canon.virtual_ts.scope_node", {
            if let Some(packet) = root_packets.for_scope(scope) {
                let packet_ctx = ScopeGenContext {
                    inference_prelude: Some(&packet.inference),
                    checks: crate::virtual_ts::expressions::TemplateValueChecks {
                        diagnostic_ownership: options
                            .diagnostic_ownership
                            .map(|_| &packet.diagnostic.diagnostic_ownership),
                        ..ctx.checks
                    },
                    ..ctx
                };
                generate_scope_node(
                    &mut packet.diagnostic.text,
                    &mut ScopeMappings::new(
                        &mut packet.diagnostic.mappings,
                        &mut packet.diagnostic.diagnostic_mappings,
                    ),
                    &packet_ctx,
                    scope,
                    "  ",
                )
            } else {
                generate_scope_node(ts, mappings, &ctx, scope, "  ")
            }
        });
    }

    if check_options.check_template_bindings {
        super::css_bind_checks::emit_css_bind_checks(
            ts,
            mappings.navigation,
            summary,
            template_binding_access,
            parses,
            &options,
        );
        profile!("canon.virtual_ts.undefined_refs", {
            generate_undefined_refs(
                parses,
                ts,
                mappings,
                summary,
                template_binding_access,
                template_offset,
                &options,
            )
        });
    }
    if let Some(usages) = &usages {
        profile!(
            "canon.virtual_ts.component_props",
            generate_component_props(
                ts,
                mappings.navigation,
                mappings.diagnostics,
                semantic_links,
                &props_ctx,
                usages,
                (
                    &mut root_packets,
                    &callback_owners,
                    expect_splices.moved_usages()
                )
            )
        );
    }
    let mut record = Vec::new();
    if !options.forwarded_root_starts.is_empty() {
        let forwarded = super::forwarded_roots::emit_forwarded_root_probes(
            ts,
            &super::forwarded_roots::ForwardedRootContext {
                summary,
                options: virtual_ts_options,
                syntactic_type_only_imported_names: options.syntactic_type_only_imported_names,
                template_binding_access,
                hoist_shared_preamble: options.hoist_shared_preamble,
            },
            options.forwarded_root_starts,
        );
        let forwarded = forwarded.unwrap_or_else(|| String::from("{}"));
        record.push((
            super::FORWARDED_RETURN_KEY,
            vize_carton::cstr!("{{}} as {forwarded}"),
        ));
    }
    if !options.instantiated_ref_starts.is_empty() {
        let refs = super::ref_instances::emit_ref_instance_probes(
            ts,
            &super::ref_instances::RefInstanceContext {
                summary,
                options: virtual_ts_options,
                syntactic_type_only_imported_names: options.syntactic_type_only_imported_names,
                template_binding_access,
                template_offset,
                vfor_enclosing_guards: &vfor_enclosing_guards,
                shared: options.shared_template_refs,
            },
            options.instantiated_ref_starts,
        );
        record.push((super::REFS_RETURN_KEY, refs));
    }
    slot_outlets.emit_root_result(ts, summary, &record);
    super::component_events::flush_emit_resolvers(ts);
    super::component_events::flush_untyped_listeners(ts);
    super::component_slots::flush_slot_contracts(ts);
    crate::virtual_ts::expressions::flush_binding_reads(ts);
}
