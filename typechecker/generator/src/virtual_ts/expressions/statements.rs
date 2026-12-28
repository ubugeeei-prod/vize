//! Template expression statement generation.
//!
//! Emits TypeScript `void (...)` statements for template expressions, with
//! optional v-if narrowing, and delegates recognized v-if chains to the
//! control-flow emitter in [`super::vif_chain`].

use super::super::types::VizeMapping;
use super::binding_mapping::BindingSource;
use super::component_ref_callbacks::generate_component_ref_callback_statement;
use super::directive_values::{DirectiveValueProjection, generate_directive_value_statement};
use super::native_props::{NativePropStatement, generate_native_prop_statement};
use super::reserved_props::{map_rewritten_binding_source, rewrite_reserved_template_binding};
use super::statement_guard::{generate_vif_guard_expression, guarded_callback_reads};
use super::ts_suppression_comments::{
    expression_source_for_typecheck, inference_callback_parameters_on_ignored_lines,
};
use super::value_checks::TemplateValueChecks;
use super::vif_chain::{VifControlFlowChain, emit_vif_control_flow_chain};
use crate::virtual_ts::scope::{
    append_chained_vif_guard_close, append_chained_vif_guard_open,
    remove_enclosing_vif_guard_prefix,
};
use crate::virtual_ts::template_binding_access::TemplateBindingAccess;
use std::borrow::Cow;
use vize_carton::{CompactString, FxHashSet, String, append, cstr, profile};
use vize_semantic::croquis::{TemplateExpression, TemplateExpressionKind};
use vize_semantic::drawer::{
    EventHandlerExpression, classify_event_handler, strip_js_comments_with_offsets,
};

mod comment_spans;
mod giant_interpolations;
mod native_literals;
pub(crate) use giant_interpolations::{
    generate_isolated_interpolations, should_isolate_interpolations,
};

/// Generate template expressions, compacting recognized v-if chains into
/// TypeScript control-flow blocks.
pub(crate) fn generate_expressions(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut Vec<VizeMapping>,
    exprs: &[&TemplateExpression],
    template_binding_access: &TemplateBindingAccess,
    context: &ExpressionListEmitContext<'_>,
) {
    if should_isolate_interpolations(exprs, context) {
        generate_isolated_interpolations(ts, mappings, exprs, template_binding_access, context);
        return;
    }
    if native_literals::should_isolate_native_literals(exprs, context) {
        native_literals::generate(ts, mappings, exprs, template_binding_access, context);
        return;
    }

    let mut index = 0;
    while let Some(&expr) = exprs.get(index) {
        if context
            .skipped_expression_ranges
            .contains(&(expr.start, expr.end))
        {
            index += 1;
            continue;
        }
        if let Some(chain) = VifControlFlowChain::collect(exprs, index) {
            emit_vif_control_flow_chain(
                ts,
                mappings,
                exprs,
                &chain,
                template_binding_access,
                context,
            );
            index = chain.end;
            continue;
        }

        profile!(
            "canon.virtual_ts.generate_expression",
            generate_expression(
                ts,
                mappings,
                expr,
                template_binding_access,
                context.template_offset,
                context.indent,
                context.checks,
            )
        );
        index += 1;
    }
}

/// Generate expressions inside control flow that already enforces a common
/// v-if guard, removing only that exact top-level guard prefix first.
pub(crate) fn generate_expressions_in_enclosing_guard(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut Vec<VizeMapping>,
    exprs: &[&TemplateExpression],
    template_binding_access: &TemplateBindingAccess,
    context: &ExpressionListEmitContext<'_>,
    enclosing_guard: Option<&str>,
) {
    let Some(enclosing_guard) = enclosing_guard else {
        generate_expressions(ts, mappings, exprs, template_binding_access, context);
        return;
    };

    let adjusted_expressions: Vec<_> = exprs
        .iter()
        .map(|expr| {
            let mut adjusted = (**expr).clone();
            adjusted.vif_guard = adjusted.vif_guard.as_ref().and_then(|guard| {
                remove_enclosing_vif_guard_prefix(guard.as_str(), enclosing_guard)
                    .map(|guard| CompactString::new(guard.as_str()))
            });
            adjusted
        })
        .collect();
    let adjusted_expression_refs: Vec<_> = adjusted_expressions.iter().collect();
    generate_expressions(
        ts,
        mappings,
        &adjusted_expression_refs,
        template_binding_access,
        context,
    );
}

pub(crate) struct ExpressionListEmitContext<'a> {
    pub(crate) skipped_expression_ranges: &'a FxHashSet<(u32, u32)>,
    pub(crate) template_offset: u32,
    pub(crate) indent: &'a str,
    pub(crate) checks: TemplateValueChecks<'a>,
}

impl<'a> ExpressionListEmitContext<'a> {
    pub(crate) fn new(
        skipped_expression_ranges: &'a FxHashSet<(u32, u32)>,
        template_offset: u32,
        indent: &'a str,
        checks: TemplateValueChecks<'a>,
    ) -> Self {
        Self {
            skipped_expression_ranges,
            template_offset,
            indent,
            checks,
        }
    }
}

/// Generate a template expression, wrapping guarded expressions so TypeScript
/// can narrow them.
pub(crate) fn generate_expression(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut Vec<VizeMapping>,
    expr: &vize_semantic::TemplateExpression,
    template_binding_access: &TemplateBindingAccess,
    template_offset: u32,
    indent: &str,
    checks: TemplateValueChecks<'_>,
) {
    let scoped_access = template_binding_access.for_scope(expr.scope_id);
    let template_binding_access = &scoped_access;
    if let Some(ref guard) = expr.vif_guard {
        if expr.kind == TemplateExpressionKind::VIf {
            generate_vif_guard_expression(
                ts,
                mappings,
                expr,
                template_binding_access,
                template_offset,
                indent,
                checks.slot_condition_reads,
            );
            return;
        }

        let trimmed_guard = guard.as_str().trim();
        let rewritten_guard =
            rewrite_reserved_template_binding(trimmed_guard, template_binding_access);
        let generated_guard = rewritten_guard
            .as_ref()
            .map_or_else(|| guard.as_str(), |s| s.as_str());
        // The authored condition has its own projection. This duplicate guard
        // only carries narrowing; mapping it onto the body would rename body
        // tokens when the condition's symbol is renamed.
        append_chained_vif_guard_open(ts, indent, generated_guard, "Narrowing-only guard");
        generate_expression_statement(
            ts,
            mappings,
            expr,
            template_binding_access,
            template_offset,
            &cstr!("{indent}  "),
            checks,
        );
        append_chained_vif_guard_close(ts, indent);
    } else {
        generate_expression_statement(
            ts,
            mappings,
            expr,
            template_binding_access,
            template_offset,
            indent,
            checks,
        );
    }
}

pub(super) fn generate_expression_statement(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut Vec<VizeMapping>,
    expr: &TemplateExpression,
    template_binding_access: &TemplateBindingAccess,
    template_offset: u32,
    indent: &str,
    checks: TemplateValueChecks<'_>,
) {
    let scoped_access = template_binding_access.for_scope(expr.scope_id);
    let template_binding_access = &scoped_access;
    let first_mapping = mappings.len();
    let generated_start = ts.len();
    emit_expression_statement(
        ts,
        mappings,
        expr,
        template_binding_access,
        template_offset,
        indent,
        checks,
    );
    if let Some(rows) = mappings.get(first_mapping..) {
        super::read_ownership::record(expr, rows, template_offset, checks);
    }
    if !template_binding_access.is_empty() {
        let expression = expression_source_for_typecheck(expr.content.as_str());
        // The same stripped text was emitted above. Retain its original byte
        // offsets rather than treating removed comments as affine source bytes.
        // Borrowed suppression comments remain identity input, as before.
        let (expression, offsets) = if matches!(expression, Cow::Owned(_)) {
            strip_js_comments_with_offsets(expr.content.as_str())
        } else {
            (expression, None)
        };
        let trimmed = expression.trim();
        let leading = expression.len() - expression.trim_start().len();
        let authored_start = (template_offset + expr.start) as usize;
        let (start, offsets) = if let Some(offsets) = offsets.as_deref() {
            let Some(offsets) = offsets.get(leading..leading + trimmed.len()) else {
                return;
            };
            (authored_start, Some(offsets))
        } else {
            (authored_start + leading, None)
        };
        map_rewritten_binding_source(
            ts,
            mappings,
            generated_start..ts.len(),
            BindingSource {
                expression: trimmed,
                start,
                offsets,
            },
            template_binding_access,
        );
    }
}

fn emit_expression_statement(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut Vec<VizeMapping>,
    expr: &TemplateExpression,
    template_binding_access: &TemplateBindingAccess,
    template_offset: u32,
    indent: &str,
    checks: TemplateValueChecks<'_>,
) {
    let src_start = (template_offset + expr.start) as usize;
    let src_end = (template_offset + expr.end) as usize;
    let is_component_ref_callback = checks
        .component_ref_callbacks
        .contains_key(&(expr.start, expr.end));
    let expression = if is_component_ref_callback {
        Cow::Borrowed(expr.content.as_str())
    } else {
        profile!(
            "canon.virtual_ts.expression.strip_comments",
            expression_source_for_typecheck(expr.content.as_str())
        )
    };
    let trimmed_expression = expression.as_ref().trim();
    if trimmed_expression.is_empty() {
        if matches!(expression, Cow::Owned(_)) {
            comment_spans::emit_unterminated_comment(ts, mappings, expr, src_start, indent);
        }
        return;
    }
    let statement_expression =
        if expr.kind == TemplateExpressionKind::VOn && trimmed_expression.starts_with(';') {
            trimmed_expression
                .trim_start_matches(|character: char| character == ';' || character.is_whitespace())
        } else {
            expression.as_ref()
        };
    if statement_expression.is_empty() {
        return;
    }
    let rewritten_expression =
        rewrite_reserved_template_binding(statement_expression.trim(), template_binding_access);
    let generated_expression = rewritten_expression
        .as_ref()
        .map_or_else(|| statement_expression, |s| s.as_str());
    let native_prop = checks.native_props.get(&(expr.start, expr.end));
    let isolated_expression = if native_prop.is_some() {
        super::incomplete::isolate_diagnostic_expression(generated_expression)
    } else if expr.kind == TemplateExpressionKind::VOn {
        super::incomplete::isolate_incomplete_handler(generated_expression)
    } else {
        super::incomplete::isolate_incomplete_expression(generated_expression)
    };
    if isolated_expression.is_owned()
        && (expr.kind != TemplateExpressionKind::VOn
            || super::incomplete::ends_unfinished(generated_expression))
    {
        crate::virtual_ts::repaired_values::record(expr.start, expr.end);
    }
    let map_recovery_terminator = isolated_expression.has_unrepaired_syntax_error();
    let generated_expression = isolated_expression.as_str();
    let mapped_bounds = isolated_expression.mapped_bounds();

    if let Some(native_prop) = native_prop {
        // An authored `:is` binding is read the way the template reads it.
        let authored_reference = native_prop.authored_component_reference();
        let rewritten_reference = authored_reference.and_then(|reference| {
            rewrite_reserved_template_binding(reference, template_binding_access)
        });
        let component_reference = rewritten_reference.as_deref().or(authored_reference);
        generate_native_prop_statement(
            ts,
            mappings,
            expr,
            native_prop,
            NativePropStatement {
                generated_expression,
                mapped_start: mapped_bounds.0,
                mapped_len: mapped_bounds.1,
                map_recovery_terminator,
                compact_read: checks.compact_native_reads,
                share_dom_type: checks.share_dom_prop_types,
                literal_target: checks.native_literal_target,
                component_reference,
                comments_elided: matches!(expression, Cow::Owned(_))
                    && rewritten_expression.is_none()
                    && !isolated_expression.is_owned()
                    && checks.template_source.is_some_and(|source| {
                        source.get(expr.start as usize..expr.end as usize)
                            == Some(expr.content.as_str())
                    }),
            },
            template_offset,
            indent,
        );
        return;
    }

    if is_component_ref_callback {
        generate_component_ref_callback_statement(
            ts,
            mappings,
            expr,
            generated_expression,
            mapped_bounds,
            template_offset,
            indent,
        );
        return;
    }

    if expr.kind == TemplateExpressionKind::CustomDirective
        && let Some(directive_value) = checks.directive_values.values.get(&(expr.start, expr.end))
    {
        generate_directive_value_statement(
            ts,
            mappings,
            expr,
            directive_value,
            DirectiveValueProjection::new(
                generated_expression,
                mapped_bounds,
                expr,
                checks.template_source,
                matches!(expression, Cow::Owned(_))
                    && rewritten_expression.is_none()
                    && !isolated_expression.is_owned(),
            ),
            template_offset,
            (indent, checks.check_unknown_directives),
        );
        return;
    }

    if expr.kind == TemplateExpressionKind::DynamicDirectiveArgument
        && !checks
            .directive_values
            .dynamic_arguments
            .contains(&(expr.start, expr.end))
    {
        super::dynamic_arguments::generate(
            ts,
            mappings,
            expr,
            (generated_expression, mapped_bounds.0, mapped_bounds.1),
            template_offset,
            indent,
            checks.template_source,
        );
        return;
    }
    let gen_stmt_start = ts.len();
    let projected_listener_callback = expr.kind == TemplateExpressionKind::VOn
        && matches!(
            classify_event_handler(expr.content.as_str()),
            EventHandlerExpression::Callback { .. }
        );
    let gen_expr_range = if projected_listener_callback {
        // This render-time copy owns only listener construction and usage.
        // This copy keeps render-time reads live for inference and narrowing,
        // but it must not own diagnostics. The typed event-scope primary still
        // checks every parameter and callback-body diagnostic (#11965, #11977).
        let inference_expression =
            inference_callback_parameters_on_ignored_lines(generated_expression);
        let inference_expression = inference_expression
            .as_ref()
            .map_or(generated_expression, String::as_str);
        append!(
            *ts,
            "{indent}// @ts-ignore Inference-only listener value; the typed event scope owns diagnostics.\n{indent}void (("
        );
        ts.push_str(inference_expression);
        append!(
            *ts,
            ") as ((...__vize_args: any[]) => unknown)); // {}\n",
            expr.kind.as_str()
        );
        // An arrow value itself does not read its captures. End the render
        // projection with guarded free-variable reads so they remain the last
        // uses after the arrow closure; otherwise TypeScript still treats the
        // repeated inner guard as an always-true final condition (#11965).
        // These are liveness-only copies: the typed event-scope primary owns
        // every authored diagnostic.
        for capture in guarded_callback_reads(expr) {
            let rewritten =
                rewrite_reserved_template_binding(capture.as_str(), template_binding_access);
            let capture = rewritten.as_deref().unwrap_or(capture.as_str());
            append!(
                *ts,
                "{indent}void ({capture}); // Listener capture liveness\n"
            );
        }
        // Keep the whole projection unmapped, including later callback-body
        // lines that a single TypeScript suppression directive cannot cover.
        // The typed event-scope copy below is the sole navigation and
        // diagnostic owner for the authored listener.
        None
    } else {
        append!(
            *ts,
            "{indent}void ({generated_expression}); // {}\n",
            expr.kind.as_str()
        );
        let start = gen_stmt_start + indent.len() + "void (".len() + mapped_bounds.0;
        Some(start..start + mapped_bounds.1)
    };
    if let Some(gen_range) = gen_expr_range {
        // Only verbatim stripped text keeps a byte-for-byte authored relation.
        let sub_spans = if matches!(expression, Cow::Owned(_))
            && rewritten_expression.is_none()
            && !isolated_expression.is_owned()
        {
            super::comment_spans::stripped_comment_sub_spans(
                expr.content.as_str(),
                src_start,
                generated_expression,
                gen_range.start,
                false,
            )
        } else {
            Vec::new()
        };
        mappings.push(VizeMapping {
            gen_range,
            src_range: src_start..src_end,
            sub_spans,
        });
    }
    append!(*ts, "{indent}// @vize-map: expr -> {src_start}:{src_end}\n",);
}

#[cfg(test)]
mod tests;
