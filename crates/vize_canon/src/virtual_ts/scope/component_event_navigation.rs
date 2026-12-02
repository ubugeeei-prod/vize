use crate::virtual_ts::template_binding_access::TemplateBindingAccess;
use std::ops::Range;

use vize_carton::{FxHashSet, cstr};
use vize_croquis::croquis::{ComponentUsage, EventListener};
use vize_croquis::{Croquis, ScopeKind};

use crate::virtual_ts::{
    component_reference::component_binding_reference,
    expressions::rewrite_reserved_template_binding, helpers::to_camel_case, types::VizeMapping,
};

use super::component_navigation::{is_ts_identifier, push_ts_single_quoted_literal};
use super::context::{ComponentPropsContext, VForPropsContext};
use super::event_handler::event_name_source_range;
use super::vif_guard_chain::{append_chained_vif_guard_close, append_chained_vif_guard_open};
use crate::virtual_ts::expressions::callback_parameters_on_ignored_line;
use crate::virtual_ts::expressions::generated_prop_value;

pub(super) fn emit_event_references(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut Vec<VizeMapping>,
    ctx: &ComponentPropsContext<'_, '_>,
    checkable_usages: &[(usize, &ComponentUsage)],
) {
    let navigation_ctx = EventNavigationContext {
        inference_prelude: ctx.inference_prelude,
        diagnostic_ownership: ctx.diagnostic_ownership,
        scopes: &ctx.summary.scopes,
        template_source: ctx.template_source,
        template_offset: ctx.template_offset,
        template_binding_access: ctx.template_binding_access,
        preserve_event_navigation: ctx.preserve_event_navigation,
        omit_navigation_references: ctx.omit_navigation_references,
        check_unknown_events: ctx.check_unknown_events,
        event_navigation_element_access: ctx.event_navigation_element_access,
        fallthrough_listener_events: ctx.fallthrough_listener_events,
        hoist_shared_preamble: ctx.hoist_shared_preamble,
    };
    for &(idx, usage) in checkable_usages {
        if is_closure_scoped(ctx.summary, usage) || ctx.dynamic_aliases.is_scoped(usage.start) {
            continue;
        }
        let component_ref = component_binding_reference(
            ctx.summary,
            ctx.options,
            ctx.syntactic_type_only_imported_names,
            usage.name.as_str(),
        );
        emit_usage_event_references(
            ts,
            mappings,
            &navigation_ctx,
            idx,
            usage,
            component_ref.as_str(),
            "  ",
        );
    }
}

pub(super) fn emit_scoped_event_references(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut Vec<VizeMapping>,
    ctx: &VForPropsContext<'_, '_>,
    usages: &[(usize, &ComponentUsage)],
    indent: &str,
) {
    let navigation_ctx = EventNavigationContext {
        inference_prelude: None,
        diagnostic_ownership: ctx.source_context.diagnostic_ownership,
        scopes: ctx.source_context.scopes,
        template_source: ctx.source_context.template,
        template_offset: ctx.source_context.offset,
        template_binding_access: ctx.template_binding_access,
        preserve_event_navigation: ctx.preserve_event_navigation,
        omit_navigation_references: ctx.omit_navigation_references,
        check_unknown_events: ctx.check_unknown_events,
        event_navigation_element_access: ctx.event_navigation_element_access,
        fallthrough_listener_events: ctx.fallthrough_listener_events,
        hoist_shared_preamble: ctx.hoist_shared_preamble,
    };
    for &(idx, usage) in usages {
        let component_ref = component_binding_reference(
            ctx.summary,
            ctx.options,
            ctx.syntactic_type_only_imported_names,
            usage.name.as_str(),
        );
        emit_usage_event_references(
            ts,
            mappings,
            &navigation_ctx,
            idx,
            usage,
            component_ref.as_str(),
            indent,
        );
    }
}

/// A closure usage moved to its expectation owner: the references its scope's
/// replay would emit (`emit_scoped_event_references`), built from the same
/// context the replay copies.
pub(super) fn emit_moved_usage_event_references(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut Vec<VizeMapping>,
    ctx: &ComponentPropsContext<'_, '_>,
    (idx, usage): (usize, &ComponentUsage),
    indent: &str,
) {
    let navigation_ctx = EventNavigationContext {
        inference_prelude: None,
        diagnostic_ownership: ctx.source_context().diagnostic_ownership,
        scopes: &ctx.summary.scopes,
        template_source: ctx.template_source,
        template_offset: ctx.template_offset,
        template_binding_access: ctx.template_binding_access,
        preserve_event_navigation: ctx.preserve_event_navigation,
        omit_navigation_references: ctx.omit_navigation_references,
        check_unknown_events: ctx.check_unknown_events,
        event_navigation_element_access: ctx.event_navigation_element_access,
        fallthrough_listener_events: ctx.fallthrough_listener_events,
        hoist_shared_preamble: ctx.hoist_shared_preamble,
    };
    let component_ref = component_binding_reference(
        ctx.summary,
        ctx.options,
        ctx.syntactic_type_only_imported_names,
        usage.name.as_str(),
    );
    emit_usage_event_references(
        ts,
        mappings,
        &navigation_ctx,
        idx,
        usage,
        component_ref.as_str(),
        indent,
    );
}

struct EventNavigationContext<'a> {
    inference_prelude: Option<&'a std::cell::RefCell<super::root_owner_packets::RootOwnerBuffer>>,
    diagnostic_ownership:
        Option<&'a crate::virtual_ts::diagnostic_ownership::DiagnosticOwnershipCollector>,
    scopes: &'a vize_croquis::ScopeChain,
    template_source: Option<&'a str>,
    template_offset: u32,
    template_binding_access: &'a TemplateBindingAccess<'a>,
    preserve_event_navigation: bool,
    omit_navigation_references: bool,
    check_unknown_events: bool,
    event_navigation_element_access: bool,
    fallthrough_listener_events: bool,
    hoist_shared_preamble: bool,
}

fn is_closure_scoped(summary: &Croquis, usage: &ComponentUsage) -> bool {
    summary
        .scopes
        .get_scope(usage.scope_id)
        .is_some_and(|scope| matches!(scope.kind, ScopeKind::VFor | ScopeKind::VSlot))
}

fn emit_usage_event_references(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut Vec<VizeMapping>,
    ctx: &EventNavigationContext<'_>,
    idx: usize,
    usage: &ComponentUsage,
    component_ref: &str,
    indent: &str,
) {
    let component_events = crate::virtual_ts::helpers::shared_types::COMPONENT_EVENTS
        .select(ctx.hoist_shared_preamble);
    let record = crate::virtual_ts::generated_names::lib("Record");
    if ctx.check_unknown_events {
        emit_event_name_checks(ts, mappings, ctx, idx, usage, component_ref, indent);
    }
    if ctx.omit_navigation_references {
        return;
    }
    let resolved_events = cstr!("__vize_events_resolved_{idx}");
    let direct_events_ref = cstr!("__vize_events_nav_{idx}");
    let kebab_events_ref = cstr!("__vize_kebab_events_nav_{idx}");
    let model_events_ref = cstr!("__vize_model_events_nav_{idx}");
    let model_completion_ref = cstr!("__vize_model_events_completion_{idx}");
    let mut emitted_direct_ref = false;
    let mut emitted_kebab_ref = false;
    let mut emitted_model_ref = false;
    let mut emitted_model_completion_ref = false;
    let mut emitted_resolved_events = false;
    let guard = usage.vif_guard.as_ref().map(|guard| {
        rewrite_reserved_template_binding(guard.as_str(), ctx.template_binding_access)
            .unwrap_or_else(|| guard.clone())
    });
    let guarded_indent = guard.as_ref().map(|_| cstr!("{indent}  "));
    let event_indent = guarded_indent.as_deref().unwrap_or(indent);
    let mut emitted_guard = false;
    for event in &usage.events {
        let camel_event_name = to_camel_case(event.name.as_str());
        let is_complete_kebab = camel_event_name != event.name && !event.name.ends_with('-');
        let Some(source_range) = event_navigation_source_range(ctx, event) else {
            continue;
        };
        if !emitted_guard {
            if let Some(guard) = guard.as_deref() {
                append_chained_vif_guard_open(ts, indent, guard, "Navigation-only guard");
            }
            emitted_guard = true;
        }
        let is_model_event = ctx.preserve_event_navigation && event.name.starts_with("update:");
        if !emitted_resolved_events && ctx.preserve_event_navigation {
            if let Some(prelude) = ctx.inference_prelude {
                let mut prelude = prelude.borrow_mut();
                let super::root_owner_packets::RootOwnerBuffer {
                    text,
                    diagnostic_ownership,
                    ..
                } = &mut *prelude;
                let inference_ctx = EventNavigationContext {
                    diagnostic_ownership: ctx.diagnostic_ownership.map(|_| &*diagnostic_ownership),
                    ..*ctx
                };
                emit_resolved_events(
                    text,
                    &inference_ctx,
                    usage,
                    component_ref,
                    idx,
                    resolved_events.as_str(),
                    event_indent,
                );
            } else {
                emit_resolved_events(
                    ts,
                    ctx,
                    usage,
                    component_ref,
                    idx,
                    resolved_events.as_str(),
                    event_indent,
                );
            }
            emitted_resolved_events = true;
        }
        if is_model_event {
            if !emitted_model_completion_ref {
                vize_l0::emit_ts!(
                    ts,
                    "{event_indent}const {model_completion_ref}: typeof {resolved_events} & {record}<string, unknown> = {resolved_events};\n"
                );
                emitted_model_completion_ref = true;
            }
            vize_l0::emit_ts!(ts, "{event_indent}void {model_completion_ref}[");
            let generated = push_ts_single_quoted_literal(ts, event.name.as_str());
            ts.push_str("];\n");
            mappings.push(VizeMapping {
                gen_range: generated,
                src_range: source_range.clone(),
                sub_spans: Vec::new(),
            });
        }
        let (events_ref, emitted_ref) = if is_model_event {
            (&model_events_ref, &mut emitted_model_ref)
        } else if is_complete_kebab {
            (&kebab_events_ref, &mut emitted_kebab_ref)
        } else {
            (&direct_events_ref, &mut emitted_direct_ref)
        };
        if !*emitted_ref {
            if ctx.preserve_event_navigation {
                vize_l0::emit_ts!(
                    ts,
                    "{event_indent}const {events_ref}: typeof {resolved_events} & {record}<string, unknown> = {resolved_events};\n"
                );
            } else {
                vize_l0::emit_ts!(
                    ts,
                    "{event_indent}const {events_ref} = undefined as unknown as {component_events}<typeof {component_ref}> & {record}<string, unknown>;\n"
                );
            }
            *emitted_ref = true;
        }

        vize_l0::emit_ts!(ts, "{event_indent}void {events_ref}");
        let event_key = if is_complete_kebab {
            camel_event_name.as_str()
        } else {
            event.name.as_str()
        };
        let event_gen_range = if !ctx.event_navigation_element_access && is_ts_identifier(event_key)
        {
            ts.push('.');
            let start = ts.len();
            ts.push_str(event_key);
            start..ts.len()
        } else {
            ts.push('[');
            let range = push_ts_single_quoted_literal(ts, event_key);
            ts.push(']');
            range
        };
        ts.push_str(";\n");
        mappings.push(VizeMapping {
            gen_range: event_gen_range,
            src_range: source_range,
            sub_spans: Vec::new(),
        });
    }
    if emitted_guard && guard.is_some() {
        append_chained_vif_guard_close(ts, indent);
    }
}

pub(in crate::virtual_ts::scope) fn has_event_name_checks(usage: &ComponentUsage) -> bool {
    usage
        .events
        .iter()
        .any(|event| !event.name_is_dynamic && !super::event_scope::is_vnode_hook(&event.name))
}

fn emit_event_name_checks(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut Vec<VizeMapping>,
    ctx: &EventNavigationContext<'_>,
    idx: usize,
    usage: &ComponentUsage,
    component_ref: &str,
    indent: &str,
) {
    // A vnode hook is a `VNodeProps` key every component accepts, not an
    // event the component declares.
    if !has_event_name_checks(usage) {
        return;
    }
    let declared_event = |event: &&EventListener| !super::event_scope::is_vnode_hook(&event.name);
    let listener_keys = crate::virtual_ts::helpers::shared_types::COMPONENT_LISTENER_KEYS
        .select(ctx.hoist_shared_preamble);
    // Handler values are checked separately. The listener keys come from the
    // canonical event surface, so raw emits, listener props and kebab aliases
    // all share the same names.
    vize_l0::emit_ts!(
        ts,
        "{indent}const __vize_event_keys_{idx}: ({listener_keys}<typeof {component_ref}>"
    );
    if ctx.fallthrough_listener_events {
        // The listeners of the root the component passes its attributes to
        // are its events too, from the same surface the prop check reads.
        let fallthrough_props = if ctx.hoist_shared_preamble {
            "import(\"vize:virtual-ts\").$FallthroughProps"
        } else {
            "$FallthroughProps"
        };
        vize_l0::emit_ts!(
            ts,
            " & {{ [K in keyof {fallthrough_props}<typeof {component_ref}> & string as K extends `on${{string}}` ? $ComponentAttrCamel<K> : never]?: unknown }}"
        );
    }
    // An empty event surface has no known names to reject a listener against.
    // Keep it open when a project augments unrelated ComponentCustomProps;
    // typed emits and inherited listeners still enforce their known keys.
    ts.push_str(
        ") extends infer __Events ? keyof __Events extends never ? unknown : keyof import('vue').ComponentCustomProps extends never ? __Events : __Events & { [K in keyof import('vue').ComponentCustomProps]?: unknown } : never = {\n",
    );
    let mut emitted_names = FxHashSet::default();
    for event in usage.events.iter().filter(declared_event) {
        let Some(source_range) = event_navigation_source_range(ctx, event) else {
            continue;
        };
        let name = cstr!(
            "on{}",
            vize_carton::capitalize(&vize_carton::camelize(event.name.as_str()))
        );
        if !emitted_names.insert(name.clone()) {
            continue;
        }
        vize_l0::emit_ts!(ts, "{indent}  ");
        let start = ts.len();
        crate::virtual_ts::helpers::push_ts_string_literal(ts, name.as_str());
        let end = ts.len();
        ts.push_str(": undefined as never,\n");
        mappings.push(VizeMapping {
            gen_range: start..end,
            src_range: source_range,
            sub_spans: Vec::new(),
        });
    }
    vize_l0::emit_ts!(ts, "{indent}}};\n{indent}void __vize_event_keys_{idx};\n");
}

fn emit_resolved_events(
    ts: &mut crate::virtual_ts::TextBuf,
    ctx: &EventNavigationContext<'_>,
    usage: &ComponentUsage,
    component_ref: &str,
    idx: usize,
    resolved_events: &str,
    indent: &str,
) {
    let component_events = crate::virtual_ts::helpers::shared_types::COMPONENT_EVENTS
        .select(ctx.hoist_shared_preamble);
    vize_l0::emit_ts!(
        ts,
        "{indent}type __vize_events_resolver_{idx} = typeof {component_ref} extends {{ __vizeResolveEvents?: infer __F }} ? (__F extends (...args: any[]) => any ? __F : (props: any) => {component_events}<typeof {component_ref}>) : (props: any) => {component_events}<typeof {component_ref}>;\n{indent}// @ts-ignore Inference-only call; the authored prop checker owns diagnostics.\n{indent}const {resolved_events} = (undefined as unknown as __vize_events_resolver_{idx})("
    );
    if !usage.spread_props.is_empty() {
        crate::virtual_ts::expressions::append_inference_props_literal(
            ts,
            usage,
            ctx.template_binding_access,
            crate::virtual_ts::expressions::ComponentPropSource::new(
                ctx.template_source,
                ctx.template_offset,
                ctx.scopes,
            )
            .with_diagnostic_ownership(ctx.diagnostic_ownership)
            .inert(),
            indent,
        );
        ts.push_str(");\n");
        return;
    }
    ts.push_str("{\n");
    let mut emitted = FxHashSet::default();
    for prop in &usage.props {
        if prop.name_is_dynamic || prop.name.as_str() == "key" || prop.name.as_str() == "ref" {
            continue;
        }
        let Some(value) = generated_prop_value(prop, ctx.template_binding_access) else {
            continue;
        };
        let name = to_camel_case(prop.name.as_str());
        if !emitted.insert(name.clone()) {
            continue;
        }
        let inline_callback = super::is_inline_callback_prop(prop);
        if inline_callback {
            vize_l0::emit_ts!(
                ts,
                "{indent}  // @ts-ignore Inference-only callback prop; mapped prop owner checks diagnostics.\n"
            );
        }
        vize_l0::emit_ts!(ts, "{indent}  ");
        let key_start = ts.len();
        vize_l0::emit_ts!(ts, "\"{name}\"");
        let key_end = ts.len();
        ts.push_str(": ");
        let value_start = ts.len();
        let owned;
        let value = if inline_callback {
            let value = value.trim_start();
            owned = callback_parameters_on_ignored_line(value);
            owned.as_ref().map_or(value, |owned| owned.as_str())
        } else {
            value.as_str()
        };
        ts.push_str(value);
        let value_end = ts.len();
        crate::virtual_ts::expressions::ComponentPropSource::new(
            ctx.template_source,
            ctx.template_offset,
            ctx.scopes,
        )
        .with_diagnostic_ownership(ctx.diagnostic_ownership)
        .with_expected_packet(ctx.inference_prelude.is_some())
        .inert()
        .record_prop_projection(usage, prop, key_start..key_end, value_start..value_end);
        ts.push_str(",\n");
    }
    vize_l0::emit_ts!(ts, "{indent}}});\n");
}

fn event_navigation_source_range(
    ctx: &EventNavigationContext<'_>,
    event: &EventListener,
) -> Option<Range<usize>> {
    if event.name_is_dynamic || event.name.is_empty() {
        return None;
    }
    event_name_source_range(
        ctx.template_source,
        ctx.template_offset,
        event.start..event.end,
        event.name.as_str(),
    )
}
