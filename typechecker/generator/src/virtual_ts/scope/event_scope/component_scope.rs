//! The component `@event` closure: the child's full emit-argument tuple is
//! the closure's rest parameter, and an inline statement body is declared
//! against the child's listener prop type so its return value is checked.

use crate::virtual_ts::scope::ScopeMappings;
use vize_carton::profile;
use vize_semantic::{EventHandlerScopeData, Scope};

use crate::virtual_ts::expressions::ComponentPropSource;
use crate::virtual_ts::types::{VirtualTsCheckOptions, VizeMapping};

use super::super::component_events::{ComponentEventTypeContext, generate_component_event_types};
use super::super::context::{EventHandlerExprContext, ScopeGenContext};
use super::super::event_handler::{event_name_source_range, generate_event_handler_expressions};
use super::EventVifGuards;
use super::event_targets::needs_typed_handler_assignment;

fn uses_fallthrough_listener_payload(
    check_options: VirtualTsCheckOptions,
    legacy_vue2: bool,
) -> bool {
    check_options.fallthrough_attributes
        || check_options.infers_omitted_native_fallthrough_listeners(legacy_vue2)
}

pub(super) fn generate_component_handler_scope(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut ScopeMappings<'_>,
    ctx: &ScopeGenContext<'_, '_>,
    scope: &Scope,
    data: &EventHandlerScopeData,
    vif_guards: EventVifGuards<'_>,
    indents: (&str, &str),
) {
    let (indent, inner_indent) = indents;
    let scope_id = scope.id.as_u32();
    let event_value = if data.has_implicit_event {
        "$event"
    } else {
        "__vize_event"
    };
    let needs_typed_handler_assignment = needs_typed_handler_assignment(data);
    // Only reached for handlers with a target component; without one there is
    // no event contract to declare.
    let generate_types = |ts: &mut crate::virtual_ts::TextBuf,
                          diagnostic_mappings: &mut Vec<VizeMapping>,
                          source_context| {
        generate_component_event_types(
            ts,
            diagnostic_mappings,
            ComponentEventTypeContext {
                summary: ctx.summary,
                virtual_ts_options: ctx.virtual_ts_options,
                data,
                scope,
                syntactic_type_only_imported_names: ctx.syntactic_type_only_imported_names,
                template_binding_access: ctx.template_binding_access,
                template_ast: ctx.template_ast,
                source_context,
                legacy_vue2: ctx.legacy_vue2,
                hoist_shared_preamble: ctx.hoist_shared_preamble,
                share_listener_relations: ctx.share_listener_relations,
                needs_typed_handler_assignment,
                fallthrough_listeners: uses_fallthrough_listener_payload(
                    ctx.check_options,
                    ctx.legacy_vue2,
                ),
                native_fallthrough_only: ctx
                    .check_options
                    .infers_omitted_native_fallthrough_listeners(ctx.legacy_vue2),
                explicit_generic: data.target_component.as_ref().and_then(|component| {
                    ctx.explicit_generics.alias_at(
                        ctx.summary,
                        component.as_str(),
                        scope.span.start,
                    )
                }),
                // Listener contracts remain owned by their authored
                // branch even when a bare-reference listener has no
                // physical outer block.
                enclosing_vif_guard: vif_guards.handler,
                // Inference may subtract only a guard that physically
                // wraps its generated call. Bare-reference listeners keep
                // their guard inside the callback instead (#12074).
                inference_outer_vif_guard: vif_guards.active_outer,
                event_inference_usages: ctx.event_inference_usages,
                event_contracts: ctx.event_contracts,
                indent,
                gated_inference: super::super::component_events::gates_inference(
                    ctx.generic_component,
                    ctx.legacy_vue2,
                ),
            },
        )
    };
    let source_context = ComponentPropSource::new(
        ctx.template_source,
        ctx.template_offset,
        &ctx.summary.scopes,
    )
    .with_expected_packet(ctx.inference_prelude.is_some());
    let event_types = if let Some(prelude) = ctx.inference_prelude {
        let mut prelude = prelude.borrow_mut();
        let super::super::root_owner_packets::RootOwnerBuffer {
            text,
            diagnostic_mappings,
            diagnostic_ownership,
            ..
        } = &mut *prelude;
        generate_types(
            text,
            diagnostic_mappings,
            source_context.with_diagnostic_ownership(
                ctx.checks
                    .diagnostic_ownership
                    .map(|_| &*diagnostic_ownership),
            ),
        )
    } else {
        generate_types(
            ts,
            mappings.diagnostics,
            source_context.with_diagnostic_ownership(ctx.checks.diagnostic_ownership),
        )
    };
    let Some(event_types) = event_types else {
        return;
    };
    let event_type = event_types.event_type;
    let handler_type = event_types.handler_type;
    let handler_type_expr = event_types.handler_type_expr;
    let handler_annotation = event_types.handler_annotation;
    let contextless_listener = event_types.contextless_listener;
    let listener_type = event_types.listener_type;
    let listener_type_expr = event_types.listener_type_expr;
    // Type the listener against the FULL emit tuple so multi-arg emits
    // keep every parameter (#1512); unresolved sigs stay variadic.
    vize_shared_lib::emit_ts!(ts, "{indent}type {listener_type} = {listener_type_expr};\n",);
    if let (Some(handler_type), Some(handler_type_expr)) = (&handler_type, &handler_type_expr) {
        vize_shared_lib::emit_ts!(ts, "{indent}type {handler_type} = {handler_type_expr};\n",);
    }
    let event_name_src_range = event_name_source_range(
        ctx.template_source,
        ctx.template_offset,
        scope.span.start..scope.span.end,
        data.event_name.as_str(),
    );
    // Keep the handler body in a function scope so assignments do not
    // narrow the surrounding render scope; `$event` is element 0.
    //
    // An inline statement body is the handler `vue-tsc` synthesizes for
    // the listener prop, so it is declared against the listener type
    // rather than merely referenced: a lone expression is returned (its
    // value is the handler's result) and anything else returns nothing,
    // which a prop typed `onSave?: () => number` rejects. The declared
    // name anchors that rejection at the authored event name (#3462).
    let inline_statement_handler = data.has_implicit_event && !ctx.legacy_vue2;
    let mut inline_name_range = None;
    let parameters = crate::virtual_ts::generated_names::lib("Parameters");
    if inline_statement_handler {
        let handler_name = vize_carton::cstr!("__vize_inline_handler_{}", scope_id);
        vize_shared_lib::emit_ts!(ts, "{indent}const ");
        let name_start = ts.len();
        ts.push_str(handler_name.as_str());
        inline_name_range = Some(name_start..ts.len());
        vize_shared_lib::emit_ts!(
            ts,
            ": {listener_type} = (...__vize_args: {parameters}<{listener_type}>) => {{\n",
        );
    } else {
        vize_shared_lib::emit_ts!(
            ts,
            "{indent}void ((...__vize_args: {parameters}<{listener_type}>) => {{\n",
        );
    }
    vize_shared_lib::emit_ts!(
        ts,
        "{inner_indent}const {event_value} = (__vize_args as unknown[])[0] as {event_type}; void {event_value};\n",
    );

    profile!(
        "canon.virtual_ts.event_handler_expressions",
        generate_event_handler_expressions(
            ts,
            mappings,
            scope_id,
            &EventHandlerExprContext {
                expressions_by_scope: ctx.expressions_by_scope,
                diagnostic_ownership: ctx.checks.diagnostic_ownership,
                data,
                check_emits: true,
                event_type: event_type.as_str(),
                event_handler_type: handler_annotation.as_deref(),
                event_handler_contextless: contextless_listener.as_deref(),
                event_listener_type: Some(listener_type.as_str()),
                event_name_src_range: event_name_src_range.clone(),
                return_single_expression: inline_statement_handler,
                enclosing_vif_guard: vif_guards.handler,
                template_binding_access: ctx.template_binding_access,
                template_source: ctx.template_source,
                template_offset: ctx.template_offset,
                indent: inner_indent,
            },
        )
    );

    if let Some(name_range) = inline_name_range {
        vize_shared_lib::emit_ts!(
            ts,
            "{indent}}};\n{indent}void __vize_inline_handler_{scope_id};\n"
        );
        let src_range = event_name_src_range.unwrap_or(
            (ctx.template_offset + scope.span.start) as usize
                ..(ctx.template_offset + scope.span.end) as usize,
        );
        mappings.push(VizeMapping {
            gen_range: name_range,
            src_range,
            sub_spans: Vec::new(),
        });
    } else {
        vize_shared_lib::emit_ts!(ts, "{indent}}});\n");
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use vize_carton::config::VueVersion;

    #[test]
    fn omitted_fallthrough_listener_payloads_are_vue3_only() {
        for (legacy_vue2, target, enabled, specified, expected) in [
            (false, None, false, false, true),
            (true, None, false, false, false),
            (false, Some(VueVersion::V2), false, false, false),
            (false, Some(VueVersion::V2_7), false, false, false),
            (false, None, true, true, true),
            (true, None, true, true, true),
            (false, None, false, true, false),
        ] {
            let options = VirtualTsCheckOptions {
                vue_compiler_target: target,
                fallthrough_attributes: enabled,
                fallthrough_attributes_specified: specified,
                ..Default::default()
            };
            assert_eq!(
                uses_fallthrough_listener_payload(options, legacy_vue2),
                expected,
                "legacy_vue2={legacy_vue2}, target={target:?}, enabled={enabled}, specified={specified}"
            );
        }
    }
}
