//! Emit planned v-if chains with typed binding receivers and authored mappings.

use super::{GuardTerm, VifBranch, VifControlFlowChain};
use crate::virtual_ts::expressions::{
    map_rewritten_template_binding, rewrite_reserved_template_binding,
    statements::{ExpressionListEmitContext, generate_expression_statement},
};
use crate::virtual_ts::{VizeMapping, template_binding_access::TemplateBindingAccess};
use vize_carton::{append, cstr};
use vize_croquis::TemplateExpression;

struct BranchContext<'a, 'b> {
    exprs: &'a [&'b TemplateExpression],
    bindings: &'a TemplateBindingAccess<'a>,
    context: &'a ExpressionListEmitContext<'b>,
}

pub(in crate::virtual_ts::expressions) fn emit_vif_control_flow_chain(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut Vec<VizeMapping>,
    exprs: &[&TemplateExpression],
    chain: &VifControlFlowChain<'_>,
    template_binding_access: &TemplateBindingAccess,
    context: &ExpressionListEmitContext<'_>,
) {
    // A nested branch can interrupt the first run, so a later run starts with
    // the exclusions of earlier siblings as its prefix. Enforce that prefix
    // once: repeating it in the final else rechecks an already narrowed value.
    let has_prefix = !chain.prefix.is_empty();
    if has_prefix {
        append!(*ts, "{}if (", context.indent);
        append_guard_prefix(ts, &chain.prefix, template_binding_access);
        ts.push_str(") {\n");
    }
    let branch_indent = cstr!("{}{}", context.indent, if has_prefix { "  " } else { "" });
    let inner_context = ExpressionListEmitContext::new(
        context.skipped_expression_ranges,
        context.template_offset,
        branch_indent.as_str(),
        context.checks,
    );
    let branch_context = BranchContext {
        exprs,
        bindings: template_binding_access,
        context: &inner_context,
    };
    for (branch_index, branch) in chain.branches.iter().enumerate() {
        emit_vif_branch_open(ts, mappings, branch, branch_index == 0, &branch_context);

        let body_indent = cstr!("{}  ", branch_indent);
        for (expr_index, expr) in exprs.iter().enumerate().take(branch.end).skip(branch.start) {
            if branch.condition_expr_index == Some(expr_index) {
                continue;
            }
            if context
                .skipped_expression_ranges
                .contains(&(expr.start, expr.end))
            {
                continue;
            }
            generate_expression_statement(
                ts,
                mappings,
                expr,
                template_binding_access,
                context.template_offset,
                &body_indent,
                context.checks,
            );
        }
    }
    append!(*ts, "{}}}\n", branch_indent);
    if has_prefix {
        append!(*ts, "{}}}\n", context.indent);
    }
}

fn emit_vif_branch_open(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut Vec<VizeMapping>,
    branch: &VifBranch<'_>,
    first: bool,
    ctx: &BranchContext<'_, '_>,
) {
    let context = ctx.context;
    let exprs = ctx.exprs;
    match (first, branch.condition) {
        (true, Some(condition)) => {
            append!(*ts, "{}if (", context.indent);
            append_guard_condition(ts, condition, mappings, branch, ctx);
            ts.push_str(") {\n");
        }
        (false, Some(condition)) => {
            append!(*ts, "{}}} else if (", context.indent);
            append_guard_condition(ts, condition, mappings, branch, ctx);
            ts.push_str(") {\n");
        }
        (false, None) => {
            append!(*ts, "{}}} else {{\n", context.indent);
        }
        (true, None) => {}
    }

    if let Some(expr) = branch
        .condition_expr_index
        .and_then(|expr_index| exprs.get(expr_index))
    {
        let src_start = (context.template_offset + expr.start) as usize;
        let src_end = (context.template_offset + expr.end) as usize;
        append!(
            *ts,
            "{}  // @vize-map: expr -> {src_start}:{src_end}\n",
            context.indent,
        );
        if let Some(slot_reads) = context.checks.slot_condition_reads {
            slot_reads.append(ts, expr, ctx.bindings, context.indent);
        }
    }
}

fn append_guard_condition(
    ts: &mut crate::virtual_ts::TextBuf,
    condition: &str,
    mappings: &mut Vec<VizeMapping>,
    branch: &VifBranch<'_>,
    ctx: &BranchContext<'_, '_>,
) {
    let template_offset = ctx.context.template_offset;
    let exprs = ctx.exprs;
    let unfinished = crate::virtual_ts::expressions::ends_unfinished(condition);
    let isolated = unfinished
        .then(|| crate::virtual_ts::expressions::isolate_incomplete_expression(condition));
    let projected = isolated.as_ref().map_or(condition, |value| value.as_str());
    let (mapped_offset, mapped_len) = isolated
        .as_ref()
        .map_or((0, condition.len()), |value| value.authored_bounds());
    let source = condition
        .get(mapped_offset..mapped_offset.saturating_add(mapped_len))
        .filter(|source| {
            isolated
                .as_ref()
                .is_none_or(|value| value.mapped_str() == *source)
        })
        .unwrap_or_default();
    // Recovery must not invent a truthy-function diagnostic for `load(`
    // repaired to `load`. The inner expression still owns its genuine errors;
    // only this rejected condition's invented predicate type is discarded.
    if unfinished {
        ts.push_str("((");
    }
    let gen_start = ts.len();
    append_binding_expression(ts, projected, ctx.bindings);
    let gen_end = ts.len();
    if unfinished {
        ts.push_str(") as unknown as boolean)");
    }
    if let Some(expr) = branch
        .condition_expr_index
        .and_then(|expr_index| exprs.get(expr_index))
    {
        if unfinished {
            crate::virtual_ts::repaired_values::record(expr.start, expr.end);
        }
        let src_start = (template_offset + expr.start) as usize + mapped_offset;
        // The retained bytes start after the repair's own grouping in the
        // generated text, which the authored offset above does not include.
        let retained_start = isolated.as_ref().map_or(gen_start, |value| {
            let prefix = projected.get(..value.mapped_bounds().0).unwrap_or_default();
            let len = rewrite_reserved_template_binding(prefix, ctx.bindings)
                .map_or(prefix.len(), |value| value.len());
            gen_start.saturating_add(len).min(gen_end)
        });
        let mapped_end = if unfinished {
            let len = rewrite_reserved_template_binding(source, ctx.bindings)
                .map_or(source.len(), |value| value.len());
            retained_start.saturating_add(len).min(gen_end)
        } else {
            gen_end
        };
        mappings.push(VizeMapping {
            gen_range: retained_start..mapped_end,
            src_range: src_start..if unfinished {
                src_start + source.len()
            } else {
                (template_offset + expr.end) as usize
            },
            sub_spans: Vec::new(),
        });
        map_rewritten_template_binding(
            ts,
            mappings,
            retained_start,
            src_start,
            source,
            ctx.bindings,
        );
    }
}

fn append_guard_prefix(
    ts: &mut crate::virtual_ts::TextBuf,
    prefix: &[GuardTerm<'_>],
    bindings: &TemplateBindingAccess,
) {
    for (index, term) in prefix.iter().enumerate() {
        if index > 0 {
            ts.push_str(" && ");
        }
        let isolated = crate::virtual_ts::expressions::ends_unfinished(term.raw)
            .then(|| crate::virtual_ts::expressions::isolate_incomplete_expression(term.raw));
        if isolated.is_some() {
            ts.push_str("((");
        }
        append_binding_expression(
            ts,
            isolated.as_ref().map_or(term.raw, |value| value.as_str()),
            bindings,
        );
        if isolated.is_some() {
            ts.push_str(") as unknown as boolean)");
        }
    }
}

fn append_binding_expression(
    ts: &mut crate::virtual_ts::TextBuf,
    expression: &str,
    bindings: &TemplateBindingAccess,
) {
    let rewritten = rewrite_reserved_template_binding(expression, bindings);
    ts.push_str(rewritten.as_deref().unwrap_or(expression));
}
