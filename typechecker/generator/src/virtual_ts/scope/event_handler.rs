//! Event-handler expression generation. The shared AST classification that
//! classifies a handler body (callable reference vs. inline callback) lives in
//! [`super::handler_shape`].

use vize_carton::{String, append, cstr};
use vize_semantic::drawer::{EventHandlerExpression, classify_event_handler_with_identifier};

use crate::virtual_ts::expressions::{
    guarded_callback_reads, map_rewritten_template_binding, rewrite_reserved_template_binding,
};
use crate::virtual_ts::types::{VizeMapping, VizeSubSpan};

use super::context::{EventHandlerExprContext, ScopeMappings};
mod assignment_flow;
mod contextual_listener;
use super::handler_shape::is_single_expression_statement;
use super::vif_guard::append_ignored_vif_guard_open;
use super::vif_guard::callback_vif_guard;

/// Generate event handler expressions inside a closure.
pub(super) fn generate_event_handler_expressions(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut ScopeMappings<'_>,
    scope_id: u32,
    ctx: &EventHandlerExprContext<'_>,
) {
    if let Some(exprs) = ctx.expressions_by_scope.get(&scope_id) {
        for expr in exprs {
            let authored_content = expr.content.as_str();
            // Native parsers report an unfinished handler at our generated
            // closing token before mapper diagnostics can own it. Retain the
            // parseable authored prefix and report the complete source value.
            let isolated = crate::virtual_ts::expressions::ends_unfinished(authored_content)
                .then(|| {
                    crate::virtual_ts::expressions::isolate_incomplete_handler(authored_content)
                })
                .filter(|value| value.is_owned());
            let unfinished = isolated.is_some();
            let (retained_offset, mapped_len) = isolated
                .as_ref()
                .map_or((0, authored_content.len()), |value| value.mapped_bounds());
            // `retained_offset` is in the repaired text, `mapped_offset` in the
            // authored value; a trimmed or regrouped repair moves them apart.
            let mapped_offset = isolated
                .as_ref()
                .map_or(0, |value| value.authored_bounds(authored_content).0);
            let source_content = authored_content
                .get(mapped_offset..mapped_offset.saturating_add(mapped_len))
                .unwrap_or_default();
            let source_content = if isolated
                .as_ref()
                .is_some_and(|value| value.mapped_str() != source_content)
            {
                ""
            } else {
                source_content
            };
            let projected_content = isolated
                .as_ref()
                .map_or(authored_content, |value| value.as_str());
            let callback_reads = guarded_callback_reads(expr);
            let scoped_access = ctx.template_binding_access.for_scope(expr.scope_id);
            let rewritten = rewrite_reserved_template_binding(projected_content, &scoped_access);
            let content = rewritten.as_deref().unwrap_or(projected_content);
            let mapped_generated_offset = if unfinished {
                let retained_prefix = projected_content.get(..retained_offset).unwrap_or_default();
                rewrite_reserved_template_binding(retained_prefix, &scoped_access)
                    .map_or(retained_prefix.len(), |value| value.len())
            } else {
                0
            };
            let mapped_generated_len = if unfinished {
                rewrite_reserved_template_binding(source_content, &scoped_access)
                    .map_or(source_content.len(), |value| value.len())
            } else {
                content.len()
            };
            // Croquis already established that an inline body owns `$event`.
            // Classify only the remaining reference/callback shapes, once.
            let (shape, handler_binding) = if ctx.data.has_implicit_event {
                (EventHandlerExpression::Inline, None)
            } else {
                classify_event_handler_with_identifier(authored_content)
            };
            let is_callable_reference = matches!(&shape, EventHandlerExpression::Reference);
            let is_callback = matches!(&shape, EventHandlerExpression::Callback { .. });
            let has_listener_value = !matches!(&shape, EventHandlerExpression::Inline);
            let is_reference = ctx.check_emits && is_callable_reference;
            let inline_callback_arg = match shape {
                EventHandlerExpression::Callback { accepts_event, .. } => {
                    Some(if accepts_event { "$event" } else { "" })
                }
                _ => None,
            };
            let event_value = if ctx.data.has_implicit_event {
                "$event"
            } else {
                "__vize_event"
            };
            let src_start = (ctx.template_offset + expr.start) as usize + mapped_offset;
            let src_end = if unfinished {
                src_start + source_content.len()
            } else {
                (ctx.template_offset + expr.end) as usize
            };
            let replay_guard = expr.vif_guard.as_ref();
            let guard = (!is_callback)
                .then_some(replay_guard)
                .flatten()
                .and_then(|guard| {
                    let guard = match ctx.enclosing_vif_guard {
                        Some(_) => callback_vif_guard(guard.as_str(), handler_binding.as_deref()),
                        None => Some(String::from(guard.as_str())),
                    }?;
                    Some(
                        rewrite_reserved_template_binding(guard.as_str().trim(), &scoped_access)
                            .unwrap_or(guard),
                    )
                });
            // A handler declared against the listener type returns its lone
            // expression, so its guard is an early exit (`vue-tsc`'s own
            // `if (!cond) throw 0`) rather than a block: a block would add
            // `undefined` to the return type when the guard is false.
            let early_exit_guard = ctx.return_single_expression;
            if let Some(ref guard) = guard {
                if early_exit_guard {
                    let isolated =
                        crate::virtual_ts::expressions::isolate_incomplete_expression(guard);
                    let guard = isolated.as_str();
                    append!(
                        *ts,
                        "{indent}// @ts-ignore Inference-only guard; authored v-if checks own diagnostics.\n{indent}if (!({guard})) throw 0;\n",
                        indent = ctx.indent,
                    );
                } else {
                    append_ignored_vif_guard_open(ts, ctx.indent, guard, "Inference-only guard");
                }
            }
            let handler_indent = if guard.is_some() && !early_exit_guard {
                cstr!("{}  ", ctx.indent)
            } else {
                String::from(ctx.indent)
            };

            // Component `@event` handlers carry the full emit listener type so
            // multi-arg emits keep every parameter (#1512). Both a bare callable
            // reference and an inline arrow/function are checked against the
            // listener type and invoked through the typed const with the full
            // argument spread. `__vize_args` is `Parameters<listener>` (a tuple),
            // so the spread always targets the listener's own parameter list,
            // verifying each parameter while avoiding TS2556.
            //
            // The listener type is an *annotation* on the const rather than the
            // parameter of an immediately-applied identity function: vue-tsc
            // assigns the handler to the child's `onEvent` prop and reports
            // `TS2322` at the `@event` attribute name, while a call reports
            // `TS2345` at the argument. TypeScript anchors a variable
            // declaration's assignability error at the declared name, so the
            // synthetic identifier is what maps back to the attribute (#3462).
            let mut listener_spans = None;
            let mut flow_spans = Vec::new();
            let gen_range = if !has_listener_value
                && !unfinished
                && rewritten.is_none()
                && exprs.len() == 1
                && ctx.data.target_component.is_none()
                && guard.is_none()
                && ctx.enclosing_vif_guard.is_none()
                && ctx
                    .template_source
                    .and_then(|raw| raw.get(expr.start as usize..expr.end as usize))
                    == Some(content)
                && let Some(plan) = assignment_flow::plan(content, &scoped_access)
            {
                let (range, spans) =
                    plan.emit(ts, src_start, &handler_indent, mappings.semantic_links);
                flow_spans = spans;
                range
            } else if !ctx.check_emits && (is_callable_reference || inline_callback_arg.is_some()) {
                append!(*ts, "{indent}void (", indent = handler_indent);
                let value_range = append_handler_content(ts, content);
                ts.push_str(");  // handler expression (emit checks disabled)\n");
                value_range
            } else if !ctx.check_emits {
                append!(*ts, "{indent}", indent = handler_indent);
                let value_range = append_handler_content(ts, content);
                ts.push_str(";  // handler expression (emit checks disabled)\n");
                value_range
            } else if let (Some(contextless), Some(listener_type)) =
                (ctx.event_handler_contextless, ctx.event_listener_type)
                && (is_reference || inline_callback_arg.is_some())
            {
                contextual_listener::emit(
                    ts,
                    mappings.diagnostics,
                    contextual_listener::Listener {
                        name: cstr!("__vize_handler_{scope_id}_{}", expr.start).as_str(),
                        content,
                        annotation: ctx.event_handler_type.unwrap_or(listener_type),
                        contextless,
                        indent: &handler_indent,
                        source: src_start..src_end,
                        event_name: ctx.event_name_src_range.clone(),
                    },
                )
            } else if let (Some(handler_type), Some(listener_type)) =
                (ctx.event_handler_type, ctx.event_listener_type)
                && (is_reference || inline_callback_arg.is_some())
            {
                let handler_name = cstr!("__vize_handler_{scope_id}_{}", expr.start);
                let stmt_start = ts.len();
                append!(*ts, "{indent}const ", indent = handler_indent);
                let name_start = ts.len();
                ts.push_str(handler_name.as_str());
                let name_end = ts.len();
                vize_shared_lib::emit_ts!(ts, ": {handler_type} | null | undefined = (");
                let value_range = append_handler_content(ts, content);
                ts.push_str(");\n");
                listener_spans = Some((stmt_start..ts.len(), name_start..name_end));
                append!(
                    *ts,
                    "{indent}if (typeof {handler_name} === \"function\") ({handler_name} as {listener_type})(...__vize_args);  // handler expression\n",
                    indent = handler_indent,
                );
                value_range
            } else if let Some(listener_type) = ctx.event_listener_type
                && (is_reference || inline_callback_arg.is_some())
            {
                let handler_name = cstr!("__vize_handler_{scope_id}_{}", expr.start);
                let stmt_start = ts.len();
                append!(*ts, "{indent}const ", indent = handler_indent);
                let name_start = ts.len();
                ts.push_str(handler_name.as_str());
                let name_end = ts.len();
                vize_shared_lib::emit_ts!(ts, ": {listener_type} | null | undefined = (");
                let value_range = append_handler_content(ts, content);
                ts.push_str(");\n");
                listener_spans = Some((stmt_start..ts.len(), name_start..name_end));
                append!(
                    *ts,
                    "{indent}if ({handler_name}) {handler_name}(...__vize_args);  // handler expression\n",
                    indent = handler_indent,
                );
                value_range
            } else if is_reference || inline_callback_arg.is_some() {
                let handler_name = cstr!("__vize_handler_{scope_id}_{}", expr.start);
                append!(
                    *ts,
                    "{indent}const {handler_name} = ((__vize_cb: ((_e: {event_type}) => unknown) | null | undefined) => __vize_cb)((",
                    indent = handler_indent,
                    event_type = ctx.event_type,
                );
                let value_range = append_handler_content(ts, content);
                ts.push_str("));\n");
                append!(
                    *ts,
                    "{indent}if ({handler_name}) {handler_name}({event_value});  // handler expression\n",
                    indent = handler_indent,
                );
                value_range
            } else if ctx.return_single_expression
                && exprs.len() == 1
                && is_single_expression_statement(authored_content)
            {
                append!(*ts, "{indent}return (", indent = handler_indent);
                let value_range = append_handler_content(ts, content);
                ts.push_str(");  // handler expression\n");
                value_range
            } else {
                append!(*ts, "{indent}", indent = handler_indent);
                let value_range = append_handler_content(ts, content);
                ts.push_str(";  // handler expression\n");
                value_range
            };
            // The declared identifier receives the handler-shape error, which
            // vue-tsc anchors at the attribute name; the initializer keeps the
            // authored expression so errors inside an inline callback still land
            // on the authored bytes. The two sub-spans replace the mapping's own
            // range entirely, so the mapping has to widen to the whole statement
            // for the identifier to be inside it — the diagnostic path looks the
            // mapping up by `gen_range` before narrowing to a sub-span.
            // When the event name cannot be located in the source the bound
            // expression is the next best anchor, so the identifier's error
            // still maps back instead of being dropped for want of a sub-span
            // (same fallback as a component prop's name/value ranges).
            if unfinished {
                crate::virtual_ts::repaired_values::record(expr.start, expr.end);
            }
            // A recovery placeholder has no authored bytes. Keep only the
            // retained prefix in source mappings and listener ownership.
            let gen_range = if unfinished {
                let start = gen_range
                    .start
                    .saturating_add(mapped_generated_offset)
                    .min(gen_range.end);
                start
                    ..start
                        .saturating_add(mapped_generated_len)
                        .min(gen_range.end)
            } else {
                gen_range
            };
            let value_range = gen_range.clone();
            let (gen_range, sub_spans) = match listener_spans {
                Some((mut stmt_gen_range, name_gen_range)) => {
                    // Invalid tails report their compiler error above. Keep a
                    // generated terminator outside this widened lookup range;
                    // otherwise it also clamps to the authored value's end.
                    if unfinished {
                        stmt_gen_range.end = gen_range.end;
                    }
                    (
                        stmt_gen_range,
                        vec![
                            VizeSubSpan {
                                gen_range: name_gen_range,
                                src_range: ctx
                                    .event_name_src_range
                                    .clone()
                                    .unwrap_or(src_start..src_end),
                            },
                            VizeSubSpan {
                                gen_range,
                                src_range: src_start..src_end,
                            },
                        ],
                    )
                }
                None => (gen_range, flow_spans),
            };
            let mut mapping = VizeMapping {
                gen_range: gen_range.clone(),
                src_range: src_start..src_end,
                sub_spans,
            };
            // A complete inline body copied verbatim has decoded byte offsets.
            // Keep repaired, rewritten and listener-specific mappings intact.
            if !unfinished
                && !has_listener_value
                && rewritten.is_none()
                && mapping.sub_spans.is_empty()
                && let Some(template) = ctx.template_source
                && let Some(raw) = template.get(expr.start as usize..expr.end as usize)
                && raw.len() != content.len()
                && vize_parser::patterns::attribute_source_span(
                    raw,
                    content,
                    oxc_span::Span::new(0, content.len() as u32),
                )
                .is_some()
            {
                mapping.sub_spans.push(VizeSubSpan {
                    gen_range: value_range.clone(),
                    src_range: src_start..src_end,
                });
                crate::virtual_ts::mapping::rebase_entities(
                    &mut mapping,
                    content,
                    template,
                    ctx.template_offset as usize,
                );
            }
            mappings.push(mapping);
            map_rewritten_template_binding(
                ts,
                mappings,
                gen_range.start,
                src_start,
                source_content,
                &scoped_access,
            );
            if has_listener_value && let Some(ownership) = ctx.diagnostic_ownership {
                ownership.borrow_mut().record(
                    crate::virtual_ts::diagnostic_ownership::InputOwner::for_listener_reference(
                        expr.scope_id.as_u32(),
                        expr.start,
                        expr.end,
                    ),
                    value_range,
                    src_start..src_end,
                    false,
                );
            }
            // Arrow-body captures are not direct uses in this generated event
            // closure. Mirror only guarded free variables after the typed
            // listener check so repeated v-if terms retain the same liveness
            // behavior as a bare listener reference (#11965).
            for capture in callback_reads {
                let rewritten = rewrite_reserved_template_binding(capture.as_str(), &scoped_access);
                let capture = rewritten.as_deref().unwrap_or(capture.as_str());
                vize_shared_lib::emit_ts!(
                    ts,
                    "{handler_indent}void ({capture}); // Listener capture liveness\n"
                );
            }
            append!(
                *ts,
                "{indent}// @vize-map: handler -> {src_start}:{src_end}\n",
                indent = handler_indent,
            );
            if guard.is_some() && !early_exit_guard {
                append!(*ts, "{indent}}}\n", indent = ctx.indent);
            }
        }
    }
}

/// Close a terminal authored line comment before emitting synthetic delimiters.
/// The inserted newline is generated-only and is excluded from the mapping.
fn append_handler_content(
    ts: &mut crate::virtual_ts::TextBuf,
    content: &str,
) -> std::ops::Range<usize> {
    let start = ts.len();
    ts.push_str(content);
    let end = ts.len();
    if crate::virtual_ts::expressions::ends_in_line_comment(content) {
        ts.push('\n');
    }
    start..end
}

/// The authored range of the event name inside an `@event` / `v-on:event`
/// attribute, given the directive's template-relative `span`.
///
/// vue-tsc anchors a wrongly-shaped handler at that name, not at the `@` and
/// not at the bound expression. Both spellings are validated against the
/// source: the directive text must start with the prefix and the event name
/// must follow it, so a span that is not the directive (or a template that
/// cannot be read back) yields `None` and the mapping falls back to the
/// expression.
pub(super) fn event_name_source_range(
    template_source: Option<&str>,
    template_offset: u32,
    span: std::ops::Range<u32>,
    event_name: &str,
) -> Option<std::ops::Range<usize>> {
    let directive = template_source?.get(span.start as usize..span.end as usize)?;
    let prefix_len = ["@", "v-on:"].into_iter().find_map(|prefix| {
        directive
            .strip_prefix(prefix)
            .filter(|rest| rest.starts_with(event_name))
            .map(|_| prefix.len())
    })?;
    let start = template_offset as usize + span.start as usize + prefix_len;
    Some(start..start + event_name.len())
}
