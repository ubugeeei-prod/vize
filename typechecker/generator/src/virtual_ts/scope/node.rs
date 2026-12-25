use super::children::generate_child_scopes;
use super::context::ScopeGenContext;
use super::emit::{append_v_for_comment, emit_v_for_loop_open};
use super::event_scope::{EventVifGuards, generate_event_handler_scope};
use super::nested_indent;
use super::slot_outlet_props::generate_scope_slot_outlet_checks;
use super::slot_scope::generate_v_slot_scope;
use super::vif_guard::{
    append_ignored_vif_guard_open, callback_vif_guard, callback_vif_guard_for_stable_aliases,
    common_vif_guard_prefix_outside_v_for_scope,
};
use crate::virtual_ts::expressions::{
    ExpressionListEmitContext, generate_expressions, generate_expressions_in_enclosing_guard,
    guarded_callback_reads, rewrite_reserved_template_binding,
};
use crate::virtual_ts::scope::ScopeMappings;
use crate::virtual_ts::types::VizeMapping;
use vize_carton::{String, append, profile};
use vize_semantic::drawer::{EventHandlerExpression, classify_event_handler};
use vize_semantic::{Scope, ScopeData, ScopeKind};

pub(super) fn generate_scope_node(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut ScopeMappings<'_>,
    ctx: &ScopeGenContext<'_, '_>,
    scope: &Scope,
    indent: &str,
) {
    let scoped_access = ctx.template_binding_access.for_scope(scope.id);
    let scoped_context = ScopeGenContext {
        template_binding_access: &scoped_access,
        ..*ctx
    };
    let ctx = &scoped_context;
    let scope_id = scope.id.as_u32();
    let inner_indent = nested_indent(indent);

    match scope.data() {
        ScopeData::VMatch(_) => {
            super::patterns::generate_expression_match(ts, mappings, ctx, scope, indent)
        }
        ScopeData::VFor(data) => {
            let capture_slots = ctx.slot_outlets.captures_scope(ctx.summary, scope.id);
            // Re-emit parent `v-if` around v-for source so TypeScript keeps narrowing (#1511).
            let enclosing_guard: Option<String> = ctx
                .expressions_by_scope
                .get(&scope_id)
                .filter(|_| ctx.check_options.check_template_bindings)
                .and_then(|exprs| common_vif_guard_prefix_outside_v_for_scope(exprs, scope));
            let enclosing_guard = enclosing_guard.as_deref();
            let (loop_indent, vfor_inner_indent) = if enclosing_guard.is_some() {
                (nested_indent(indent), nested_indent(&inner_indent))
            } else {
                (String::from(indent), inner_indent.clone())
            };
            if let Some(guard) = enclosing_guard {
                let parent = ctx
                    .template_binding_access
                    .for_scope(scope.parent().unwrap_or(scope.id));
                let rewritten = rewrite_reserved_template_binding(guard, &parent);
                super::append_chained_vif_guard_open(
                    ts,
                    indent,
                    rewritten.as_deref().unwrap_or(guard),
                    "Narrowing-only guard",
                );
            }
            // Inner checks fold their own chain. Keep this wrapper open so the
            // next sibling v-for continues it instead of repeating the guard.
            let suspended = enclosing_guard
                .is_some()
                .then(super::vif_guard_chain::SuspendedChain::suspend);
            append_v_for_comment(
                ts,
                &loop_indent,
                "v-for scope",
                data.value_alias.as_str(),
                data.source.as_str(),
            );
            emit_v_for_loop_open(
                ts,
                mappings,
                ctx.template_offset,
                ctx.summary.scopes.v_for_source_offset(scope.id),
                true,
                &loop_indent,
                scope,
                ctx.template_binding_access,
                capture_slots,
                |ts, mappings| {
                    // Restore the complete branch after the callback boundary.
                    let callback_guard = enclosing_guard
                        .filter(|_| capture_slots)
                        .and_then(|guard| callback_vif_guard(guard, None));
                    let callback_indent = if let Some(guard) = callback_guard.as_deref() {
                        let rewritten =
                            rewrite_reserved_template_binding(guard, ctx.template_binding_access);
                        let guard = rewritten.as_deref().unwrap_or(guard);
                        append_ignored_vif_guard_open(
                            ts,
                            vfor_inner_indent.as_str(),
                            guard,
                            "Narrowing-only guard",
                        );
                        nested_indent(&vfor_inner_indent)
                    } else {
                        vfor_inner_indent.clone()
                    };

                    // Mark v-for variables as used to avoid TS6133
                    for value in &data.value_bindings {
                        append!(*ts, "{callback_indent}void {value};\n");
                    }
                    if let Some(ref key) = data.key_alias {
                        append!(*ts, "{callback_indent}void {key};\n");
                    }
                    if let Some(ref index) = data.index_alias {
                        append!(*ts, "{callback_indent}void {index};\n");
                    }
                    emit_scope_usage_bindings(ts, mappings, ctx, scope_id, &callback_indent);

                    if ctx.expect_splices.has_scope(scope_id) {
                        ctx.expect_splices.generate_expressions(
                            ts,
                            mappings,
                            ctx,
                            scope_id,
                            &callback_indent,
                            enclosing_guard,
                        );
                    } else if let Some(exprs) = ctx.expressions_by_scope.get(&scope_id)
                        && ctx.check_options.check_template_bindings
                    {
                        generate_expressions_in_enclosing_guard(
                            ts,
                            mappings,
                            exprs,
                            ctx.template_binding_access,
                            &ExpressionListEmitContext::new(
                                ctx.skipped_expression_ranges,
                                ctx.template_offset,
                                &callback_indent,
                                ctx.checks,
                            ),
                            enclosing_guard,
                        );
                    }
                    generate_scope_slot_outlet_checks(
                        ts,
                        mappings,
                        scope_id,
                        ctx,
                        &callback_indent,
                    );

                    profile!(
                        "canon.virtual_ts.child_scopes",
                        generate_child_scopes(ts, mappings, ctx, scope_id, &callback_indent)
                    );
                    if capture_slots {
                        ctx.slot_outlets.emit_result(
                            ts,
                            ctx.summary,
                            Some(scope.id),
                            &callback_indent,
                        );
                    }

                    if callback_guard.is_some() {
                        append!(*ts, "{vfor_inner_indent}}}\n");
                    }
                },
            );
            drop(suspended);
            if enclosing_guard.is_some() {
                super::append_chained_vif_guard_close(ts, indent);
            }
        }
        ScopeData::VSlot(data) => {
            generate_v_slot_scope(ts, mappings, ctx, scope, data, indent, &inner_indent);
        }
        ScopeData::EventHandler(_)
            if ctx
                .slot_outlets
                .covers_event_handler_scope(scope.span.start, scope.span.end) => {}
        ScopeData::EventHandler(data) if ctx.check_options.check_event_handlers() => {
            // Callback bodies execute after the render branch has finished, so
            // mutable captures must not inherit its narrowing. Immutable
            // `v-for` aliases and `v-slot` parameters are the exception:
            // TypeScript preserves their narrowing across closures. Bare
            // listener values retain the full render guard inside their
            // generated handler. Only deferred callbacks need the outer block:
            // wrapping a bare reference also hides shared inference
            // declarations from sibling listeners (#11965, #11973, #12005,
            // #12017, #12593).
            let expressions = ctx.expressions_by_scope.get(&scope_id);
            let has_deferred_callback = expressions.is_some_and(|expressions| {
                expressions.iter().any(|expression| {
                    matches!(
                        classify_event_handler(expression.content.as_str()),
                        EventHandlerExpression::Callback { .. }
                    )
                })
            });
            let has_listener_reference = expressions.is_some_and(|expressions| {
                expressions.iter().any(|expression| {
                    matches!(
                        classify_event_handler(expression.content.as_str()),
                        EventHandlerExpression::Reference
                    )
                })
            });
            let common_guard =
                expressions.and_then(|exprs| super::vif_guard::common_vif_guard_prefix(exprs));
            let enclosing_guard = if has_deferred_callback {
                let stable_callback_aliases: Vec<_> = ctx
                    .summary
                    .scopes
                    .bindings_visible_from(scope.id)
                    .into_iter()
                    .filter_map(|(name, _, kind)| {
                        matches!(kind, ScopeKind::VFor | ScopeKind::VSlot).then_some(name)
                    })
                    .collect();
                let reads_stable_callback_alias = expressions.is_some_and(|expressions| {
                    expressions.iter().any(|expression| {
                        guarded_callback_reads(expression)
                            .iter()
                            .any(|read| stable_callback_aliases.contains(&read.as_str()))
                    })
                });
                reads_stable_callback_alias
                    .then_some(common_guard.as_deref())
                    .flatten()
                    .and_then(|guard| {
                        callback_vif_guard_for_stable_aliases(guard, &stable_callback_aliases)
                    })
            } else if has_listener_reference {
                data.target_component.as_ref().and(common_guard)
            } else {
                None
            }
            .map(|guard| {
                rewrite_reserved_template_binding(guard.as_str(), ctx.template_binding_access)
                    .unwrap_or(guard)
            });
            let outer_guard = has_deferred_callback
                .then_some(enclosing_guard.as_deref())
                .flatten();
            let handler_indent = if let Some(guard) = outer_guard {
                super::append_chained_vif_guard_open(ts, indent, guard, "Listener branch guard");
                inner_indent.clone()
            } else {
                String::from(indent)
            };
            let handler_inner_indent = nested_indent(&handler_indent);
            generate_event_handler_scope(
                ts,
                mappings,
                ctx,
                scope,
                data,
                EventVifGuards {
                    handler: enclosing_guard.as_deref(),
                    active_outer: outer_guard,
                },
                (handler_indent.as_str(), handler_inner_indent.as_str()),
            );
            if outer_guard.is_some() {
                super::append_chained_vif_guard_close(ts, indent);
            }
        }
        _ if ctx.expect_splices.has_scope(scope_id) => {
            emit_scope_usage_bindings(ts, mappings, ctx, scope_id, indent);
            ctx.expect_splices
                .generate_expressions(ts, mappings, ctx, scope_id, indent, None);
            generate_scope_slot_outlet_checks(ts, mappings, scope_id, ctx, indent);
        }
        _ => {
            generate_scope_contents(ts, mappings, ctx, scope, indent);
            if matches!(scope.data(), ScopeData::VWhen(_)) {
                generate_child_scopes(ts, mappings, ctx, scope_id, indent);
            }
        }
    }
}

pub(super) fn generate_scope_contents(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut ScopeMappings<'_>,
    ctx: &ScopeGenContext<'_, '_>,
    scope: &Scope,
    indent: &str,
) {
    let scope_id = scope.id.as_u32();
    emit_scope_usage_bindings(ts, mappings, ctx, scope_id, indent);
    if let Some(exprs) = ctx.expressions_by_scope.get(&scope_id)
        && ctx.check_options.check_template_bindings
    {
        generate_expressions(
            ts,
            mappings,
            exprs,
            ctx.template_binding_access,
            &ExpressionListEmitContext::new(
                ctx.skipped_expression_ranges,
                ctx.template_offset,
                indent,
                ctx.checks,
            ),
        );
    }
    generate_scope_slot_outlet_checks(ts, mappings, scope_id, ctx, indent);
}

/// Declare what the usages evaluated in `scope_id` resolve through, before
/// anything in its body reads them.
pub(super) fn emit_scope_usage_bindings(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut Vec<VizeMapping>,
    ctx: &ScopeGenContext<'_, '_>,
    scope_id: u32,
    indent: &str,
) {
    ctx.dynamic_aliases
        .emit_scope(ts, scope_id, indent, |ts, start| {
            if let Some(source) = ctx.template_source {
                ctx.explicit_generics.emit_usage(
                    ts,
                    Some(&mut *mappings),
                    (source, ctx.template_offset),
                    start,
                    vize_semantic::drawer::dynamic_component_alias(start).as_str(),
                    indent,
                );
            }
        });
}
