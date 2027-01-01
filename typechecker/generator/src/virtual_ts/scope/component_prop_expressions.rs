use crate::virtual_ts::diagnostic_ownership::InputOwner;
use crate::virtual_ts::expressions::ComponentPropSource;
use vize_carton::{FxHashMap, FxHashSet};
use vize_semantic::{Croquis, TemplateExpressionKind};

use super::component_prop_checker::contains_inline_function_prop_value;
use super::component_props::{
    component_name_matches_external_template_binding, component_usage_has_checkable_binding,
    has_script_binding,
};
use super::context::ScopeGenerationOptions;
use super::inline_callback_classifier::LegacyInlineCallbacks;
use super::slot_outlet_props::SlotOutletChecks;

#[derive(Default)]
pub(super) struct ComponentPropExpressionPlan {
    pub(super) skipped: FxHashSet<(u32, u32)>,
    pub(super) owners: FxHashMap<(u32, u32, u32), InputOwner>,
}

pub(super) fn collect_component_prop_expression_ranges(
    summary: &Croquis,
    options: &ScopeGenerationOptions<'_, '_>,
    (slot_outlets, template_binding_access): (
        &SlotOutletChecks,
        &crate::virtual_ts::template_binding_access::TemplateBindingAccess,
    ),
) -> ComponentPropExpressionPlan {
    if !options.check_options.check_props {
        return ComponentPropExpressionPlan::default();
    }

    let mut plan = ComponentPropExpressionPlan {
        skipped: slot_outlets.expression_ranges(
            summary,
            ComponentPropSource::new(
                options.template_ast.map(|root| root.source),
                0,
                &summary.scopes,
            ),
            options.check_options.check_slot_outlet_props,
            template_binding_access,
        ),
        owners: FxHashMap::default(),
    };
    let positions: FxHashSet<_> = if options.diagnostic_ownership.is_some() {
        summary
            .template_expressions
            .iter()
            .map(|expr| {
                (
                    expr.scope_id.as_u32(),
                    expr.start as usize,
                    expr.end as usize,
                )
            })
            .collect()
    } else {
        FxHashSet::default()
    };
    let source = ComponentPropSource::new(
        options.template_ast.map(|root| root.source),
        0,
        &summary.scopes,
    );
    let contextual = if options.diagnostic_ownership.is_some() {
        options
            .template_ast
            .map(crate::virtual_ts::diagnostic_ownership::contextual_prop_facts)
            .unwrap_or_default()
    } else {
        Default::default()
    };
    let external_template_bindings = &options.virtual_ts_options.external_template_bindings;
    let usages = vize_semantic::facts::component_usage_slice(summary);
    if usages.is_empty() {
        return plan;
    }
    let callbacks = LegacyInlineCallbacks::from_root(
        options.template_ast,
        options.legacy_vue2 && !external_template_bindings.is_empty(),
    );
    crate::virtual_ts::script_facts::with_bindings(summary, |bindings| {
        for usage in usages {
            let has_checkable_binding = component_usage_has_checkable_binding(
                bindings,
                usage,
                external_template_bindings,
                options.component_binding_check,
                options.legacy_vue2,
                &callbacks,
            );
            if !has_checkable_binding && !options.legacy_vue2 {
                continue;
            }
            let legacy_external = options.legacy_vue2
                && !has_script_binding(bindings, usage)
                && component_name_matches_external_template_binding(
                    usage.name.as_str(),
                    external_template_bindings,
                );
            if let Some(collector) = options.diagnostic_ownership {
                refuse_ambiguous_prop_spans(collector, usage);
            }
            for spread in &usage.spread_props {
                // The generic props call checks the entire bag and owns its precise
                // rewrite mapping. A duplicate bare statement would route the same
                // spread through the older token scanner.
                for expr in &summary.template_expressions {
                    if expr.kind == TemplateExpressionKind::VBind
                        && expr.scope_id == usage.scope_id
                        && expr.start >= spread.start
                        && expr.end <= spread.end
                        && expr.content.as_str().trim() == spread.expression.as_str().trim()
                    {
                        plan.skipped.insert((expr.start, expr.end));
                    }
                }
            }
            // The mapped props call owns the name and value of a
            // `v-bind:[name]` binding, as it owns a spread (#13269).
            for prop in &usage.props {
                let dynamic_model =
                    crate::virtual_ts::expressions::is_dynamic_model_binding(source.template, prop);
                if !dynamic_model
                    && !crate::virtual_ts::expressions::is_dynamic_name_binding(
                        source.template,
                        prop,
                    )
                {
                    continue;
                }
                // A legacy external callback can exclude this component
                // from the props call. Keep the key independent and let
                // the callback exemption below handle only the value.
                if !has_checkable_binding {
                    continue;
                }
                let value = prop.value.as_deref().unwrap_or_default().trim();
                let mapped_value = if dynamic_model {
                    !value.is_empty()
                        && !crate::virtual_ts::expressions::computed_payload_needs_repair(
                            value,
                            template_binding_access,
                            source.scopes,
                            usage.scope_id,
                        )
                        && crate::virtual_ts::expressions::model_value_range(source, prop).is_some()
                } else {
                    crate::virtual_ts::expressions::dynamic_bind_value_range(source, prop).is_some()
                };
                let mapped_key = (!dynamic_model
                    || (!prop.name.trim().is_empty()
                        && !crate::virtual_ts::expressions::computed_payload_needs_repair(
                            prop.name.trim(),
                            template_binding_access,
                            source.scopes,
                            usage.scope_id,
                        )))
                    && crate::virtual_ts::expressions::name_source_range(source, prop).is_some();
                for expr in &summary.template_expressions {
                    let owned = match expr.kind {
                        TemplateExpressionKind::VBind if !dynamic_model && mapped_value => value,
                        TemplateExpressionKind::VModel if dynamic_model && mapped_value => value,
                        TemplateExpressionKind::DynamicDirectiveArgument if mapped_key => {
                            prop.name.trim()
                        }
                        _ => continue,
                    };
                    if expr.scope_id == usage.scope_id
                        && expr.start >= prop.start
                        && expr.end <= prop.end
                        && expr.content.as_str().trim() == owned
                    {
                        plan.skipped.insert((expr.start, expr.end));
                    }
                }
            }
            for prop in &usage.props {
                if has_checkable_binding
                    && !legacy_external
                    && let Some(collector) = options.diagnostic_ownership
                    && let Some(reads) = contextual.reads.get(&(prop.start, prop.end))
                    && let Some(value_range) = source.value_source_range(prop)
                    && source
                        .template
                        .and_then(|text| text.get(value_range.clone()))
                        .is_some_and(|text| text == reads.raw.as_str())
                    && let Ok(value_start) = u32::try_from(value_range.start)
                {
                    collector.borrow_mut().prepare_independent_reads(
                        summary,
                        bindings,
                        usage,
                        prop,
                        reads,
                        value_start,
                    );
                }
                if contextual.unproven.contains(&(prop.start, prop.end))
                    && let Some(collector) = options.diagnostic_ownership
                    && let Some(owner) = InputOwner::for_expected_projection(usage, prop)
                {
                    collector.borrow_mut().refuse_owner(owner);
                }
                if options.diagnostic_ownership.is_some()
                    && let Some(owner) = InputOwner::for_prop(usage, prop)
                    && let Some(value) = source.value_source_range(prop)
                    && positions.contains(&(usage.scope_id.as_u32(), value.start, value.end))
                {
                    plan.owners.insert(
                        (
                            usage.scope_id.as_u32(),
                            value.start as u32,
                            value.end as u32,
                        ),
                        owner,
                    );
                }
                if prop.name_is_dynamic && !legacy_external {
                    continue;
                }
                let Some(value) = prop.value.as_ref() else {
                    continue;
                };
                if !prop.is_dynamic {
                    continue;
                }
                let value = value.as_str().trim();
                let contains_callback = if legacy_external {
                    callbacks.has_inline_function(value)
                } else {
                    contains_inline_function_prop_value(value)
                };
                if !contains_callback {
                    continue;
                }
                // Checkable components validate inline function props through the
                // prop checker. Legacy Vue 2 library globals are intentionally not
                // prop-checked, so emitting those callbacks standalone would leave
                // parameters uncontextualized and report TS7006 false positives.
                for expr in &summary.template_expressions {
                    if expr.kind == TemplateExpressionKind::VBind
                        && expr.scope_id == usage.scope_id
                        && expr.start >= prop.start
                        && expr.end <= prop.end
                        && expr.content.as_str().trim() == value
                    {
                        plan.skipped.insert((expr.start, expr.end));
                    }
                }
            }
        }
    });

    plan
}

/// One authored v-model can produce both a value and a modifier prop. Sharing
/// their source range does not make them the same semantic diagnostic input.
/// Production rows follow authored order; refuse the whole usage if a caller
/// supplies an ordering for which this linear identity proof cannot hold.
fn refuse_ambiguous_prop_spans(
    collector: &crate::virtual_ts::diagnostic_ownership::DiagnosticOwnershipCollector,
    usage: &vize_semantic::croquis::ComponentUsage,
) {
    let mut previous = None;
    for prop in &usage.props {
        let span = (prop.start, prop.end);
        if previous.is_some_and(|previous| span < previous) {
            let mut ledger = collector.borrow_mut();
            for prop in &usage.props {
                if let Some(owner) = InputOwner::for_expected_projection(usage, prop) {
                    ledger.refuse_owner(owner);
                }
            }
            return;
        }
        if previous == Some(span)
            && let Some(owner) = InputOwner::for_expected_projection(usage, prop)
        {
            collector.borrow_mut().refuse_owner(owner);
        }
        previous = Some(span);
    }
}
