use crate::ir::SetEventIRNode;
use vize_atelier_core::codegen::document::EmitDocument;
use vize_atelier_core::steps::{
    expression::is_typescript_function_expression_node, is_event_handler_reference_node,
};
use vize_carton::cstr;

pub(super) use super::super::expression_retained::resolve_inline_handler_node as resolve_inline_handler;
use super::super::{
    context::GenerateContext, escape_js_string_literal, expression::is_simple_path_expression,
};

/// Generate SetEvent
pub(super) fn generate_set_event(ctx: &mut GenerateContext, set_event: &SetEventIRNode<'_>) {
    // The runtime's `on` and `onBinding` wrap the handler themselves; only a
    // delegated listener stores an invoker.
    if set_event.delegate {
        ctx.use_helper("createInvoker");
    }

    let element = cstr!("n{}", set_event.element);
    let event_name = &set_event.key.content;

    // Handler references and callbacks keep their expression anchors;
    // rewritten inline bodies are emitted unanchored.
    let invoker_body = if let Some(value) = set_event.value.as_deref() {
        // Keep L3's checked direct-reference path free of expression reparses.
        if ctx.jsx_closure {
            // JSX listener values are evaluated when the listener is attached.
            // Template handler references remain closures over the render context.
            ctx.spanned_expression_node(value)
        } else if is_simple_path_expression(value.content.trim())
            || is_event_handler_reference_node(value)
        {
            let mut body = EmitDocument::plain("e => ");
            body.push_spanned(&ctx.spanned_handler_reference_node(value));
            body.push_str("(e)");
            body
        } else if is_typescript_function_expression_node(value) {
            // Authored and transformed callbacks already own their parameters,
            // including TypeScript-annotated ones such as `(e: MouseEvent) => …`.
            ctx.spanned_expression_node(value)
        } else {
            let body = resolve_inline_handler(ctx, value);
            if ctx.structural_slot_spans || (!set_event.key.is_static && !set_event.effect) {
                // Retained `v-once` uses a structural slot, while the native
                // lane projects it directly. Preserve the same authored
                // wrapper anchor for the native one-time computed listener.
                ctx.spanned_at(
                    &body,
                    (value.loc.span.start < value.loc.span.end).then_some(value.loc.span.start),
                )
            } else {
                EmitDocument::from(body)
            }
        }
    } else {
        EmitDocument::plain("() => {}")
    };

    // Wrap with withModifiers if there are DOM modifiers (stop, prevent, etc.)
    let wrapped_handler = if !set_event.modifiers.non_keys.is_empty() {
        ctx.use_helper("withModifiers");
        wrap_handler(
            "_withModifiers(",
            &invoker_body,
            &set_event.modifiers.non_keys,
        )
    } else {
        invoker_body
    };
    // Key filtering wraps the DOM guard: a non-matching key must not stop
    // propagation or prevent the default action before it is rejected.
    let wrapped_handler = if !set_event.modifiers.keys.is_empty() {
        ctx.use_helper("withKeys");
        wrap_handler("_withKeys(", &wrapped_handler, &set_event.modifiers.keys)
    } else {
        wrapped_handler
    };

    if set_event.delegate {
        ctx.add_delegate_event(event_name);
        // Assigning the slot again would drop the earlier listener, so a
        // second `@click` on the element joins it through `delegate`.
        let line = if ctx.claim_delegated_listener(set_event.element, event_name) {
            listener_line(
                [&element, ".$evt", event_name, " = _createInvoker("],
                &wrapped_handler,
            )
        } else {
            ctx.use_helper("delegate");
            listener_line(
                ["_delegate(", &element, ", \"", event_name, "\", "],
                &wrapped_handler,
            )
        };
        ctx.push_line_spanned(&line);
    } else if set_event.effect {
        // A dynamic event name rebinds inside a render effect. Vue 3.6's
        // `onBinding` wraps the handler and removes the previous listener
        // through `onEffectCleanup`, so a renamed event never stays bound.
        ctx.use_helper("renderEffect");
        let event_expr = ctx.spanned_expression_node(&set_event.key);
        ctx.push_line("_renderEffect(() => {");
        ctx.indent();
        emit_on_binding(ctx, set_event, &element, &event_expr, &wrapped_handler);
        ctx.deindent();
        ctx.push_line("})");
    } else if !set_event.key.is_static {
        // `v-once` evaluates a computed event name at mount without creating
        // a render effect. It still needs `onBinding`: quoting the expression
        // would attach a listener for its source spelling instead of its
        // evaluated value.
        let event_expr = ctx.spanned_expression_node(&set_event.key);
        emit_on_binding(ctx, set_event, &element, &event_expr, &wrapped_handler);
    } else {
        // A listener that is not delegated attaches directly.
        ctx.use_helper("on");
        let quoted_name = escape_js_string_literal(event_name);

        let has_options = set_event.modifiers.options.once
            || set_event.modifiers.options.capture
            || set_event.modifiers.options.passive;

        if has_options {
            let mut opts = std::vec::Vec::new();
            if set_event.modifiers.options.once {
                opts.push("once: true");
            }
            if set_event.modifiers.options.capture {
                opts.push("capture: true");
            }
            if set_event.modifiers.options.passive {
                opts.push("passive: true");
            }
            // The handler keeps its expression anchors, as a delegated one does.
            let mut line = EmitDocument::plain(&cstr!("_on({}, \"{}\", ", element, quoted_name));
            line.push_spanned(&wrapped_handler);
            line.push_str(", {");
            ctx.push_line_spanned(&line);
            ctx.indent();
            for (index, opt) in opts.iter().enumerate() {
                let comma = if index + 1 < opts.len() { "," } else { "" };
                ctx.push_line_fmt(format_args!("{opt}{comma}"));
            }
            ctx.deindent();
            ctx.push_line("})");
        } else {
            let line = listener_line(
                ["_on(", &element, ", \"", &quoted_name, "\", "],
                &wrapped_handler,
            );
            ctx.push_line_spanned(&line);
        }
    }
}

/// `open` + handler + `)`, written into one buffer of the final size.
fn listener_line<const N: usize>(open: [&str; N], handler: &EmitDocument) -> EmitDocument {
    let capacity = open.iter().map(|part| part.len()).sum::<usize>() + handler.len() + 1;
    let mut line = EmitDocument::with_capacity(capacity, true);
    for part in open {
        line.push_str(part);
    }
    line.push_spanned(handler);
    line.push_str(")");
    line
}

/// Emit one dynamic listener attachment, either directly for `v-once` or as
/// the body of a render effect for an ordinary computed event name.
fn emit_on_binding(
    ctx: &mut GenerateContext<'_>,
    set_event: &SetEventIRNode<'_>,
    element: &str,
    event_expr: &EmitDocument,
    wrapped_handler: &EmitDocument,
) {
    ctx.use_helper("onBinding");
    let options = event_listener_options(set_event);
    let mut line = EmitDocument::plain(&cstr!("_onBinding({}, ", element));
    line.push_spanned(event_expr);
    line.push_str(", ");
    line.push_spanned(wrapped_handler);
    if options.is_empty() {
        line.push_str(")");
        ctx.push_line_spanned(&line);
        return;
    }

    line.push_str(", {");
    ctx.push_line_spanned(&line);
    ctx.indent();
    for (index, opt) in options.iter().enumerate() {
        let comma = if index + 1 < options.len() { "," } else { "" };
        ctx.push_line_fmt(format_args!("{opt}{comma}"));
    }
    ctx.deindent();
    ctx.push_line("})");
}

/// `callee` + handler + `, [` + list + `])`, keeping the handler's anchors.
fn wrap_handler(callee: &str, handler: &EmitDocument, list: &[&str]) -> EmitDocument {
    let capacity =
        callee.len() + handler.len() + list.iter().map(|s| s.len() + 3).sum::<usize>() + 5;
    let mut out = EmitDocument::with_capacity(capacity, handler.is_recording());
    out.push_str(callee);
    out.push_spanned(handler);
    out.push_str(", [");
    for (index, item) in list.iter().enumerate() {
        if index > 0 {
            out.push_str(",");
        }
        out.push_str("\"");
        out.push_str(&escape_js_string_literal(item));
        out.push_str("\"");
    }
    out.push_str("])");
    out
}

/// `addEventListener` options requested by `.once`, `.capture` and `.passive`.
fn event_listener_options(set_event: &SetEventIRNode<'_>) -> std::vec::Vec<&'static str> {
    let mut options = std::vec::Vec::new();
    if set_event.modifiers.options.once {
        options.push("once: true");
    }
    if set_event.modifiers.options.capture {
        options.push("capture: true");
    }
    if set_event.modifiers.options.passive {
        options.push("passive: true");
    }
    options
}
