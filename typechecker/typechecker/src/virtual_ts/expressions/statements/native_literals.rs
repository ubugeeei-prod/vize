//! Bound native prop checks whose values cannot read or mutate authored state.

use super::super::value_checks::NATIVE_LITERAL_ISOLATION_THRESHOLD;
use super::ExpressionListEmitContext;
use crate::virtual_ts::{VizeMapping, template_binding_access::TemplateBindingAccess};
use vize_carton::{append, cstr};
use vize_semantic::croquis::{TemplateExpression, TemplateExpressionKind};

// A 16..1024 sweep on 8,192 checks puts both TS7 and tsrs near their
// checker-time minimum at 64, while retaining a smaller projection.
const NATIVE_LITERAL_CHUNK: usize = 64;

fn independent_literal(value: &str) -> bool {
    let value = value.trim();
    matches!(value, "null" | "true" | "false")
        || !value.is_empty() && value.bytes().all(|byte| byte.is_ascii_digit())
}

pub(super) fn should_isolate_native_literals(
    expressions: &[&TemplateExpression],
    context: &ExpressionListEmitContext<'_>,
) -> bool {
    // Other projection passes can read a generated name even when their
    // expressions are skipped here. Escaped spellings retain the old scope.
    if !context.checks.native_literal_isolation_safe
        || expressions.len() < NATIVE_LITERAL_ISOLATION_THRESHOLD
    {
        return false;
    }
    let mut active = 0;
    for expression in expressions {
        if expression.kind != TemplateExpressionKind::VBind
            || expression.vif_guard.is_some()
            || !independent_literal(expression.content.as_str())
            || !context
                .checks
                .native_props
                .contains_key(&(expression.start, expression.end))
        {
            return false;
        }
        if context
            .skipped_expression_ranges
            .contains(&(expression.start, expression.end))
        {
            continue;
        }
        active += 1;
    }
    active >= NATIVE_LITERAL_ISOLATION_THRESHOLD
}

pub(super) fn generate(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut Vec<VizeMapping>,
    expressions: &[&TemplateExpression],
    access: &TemplateBindingAccess,
    context: &ExpressionListEmitContext<'_>,
) {
    let indent = cstr!("{}  ", context.indent);
    let mut targets = Vec::new();
    let mut emitted = 0;
    for expression in expressions {
        if context
            .skipped_expression_ranges
            .contains(&(expression.start, expression.end))
        {
            continue;
        }
        if emitted % NATIVE_LITERAL_CHUNK == 0 {
            targets.clear();
            append!(*ts, "{}void (() => {{\n", context.indent);
        }
        let target = context
            .checks
            .native_props
            .get(&(expression.start, expression.end))
            .and_then(|binding| binding.dom_target_key())
            .map(|key| {
                if let Some((_, id)) = targets.iter().find(|(previous, _)| *previous == key) {
                    *id
                } else {
                    targets.push((key, expression.start));
                    expression.start
                }
            });
        super::generate_expression(
            ts,
            mappings,
            expression,
            access,
            context.template_offset,
            indent.as_str(),
            super::TemplateValueChecks {
                compact_native_reads: true,
                native_literal_target: target,
                ..context.checks
            },
        );
        emitted += 1;
        if emitted % NATIVE_LITERAL_CHUNK == 0 {
            append!(*ts, "{}}});\n", context.indent);
        }
    }
    if emitted % NATIVE_LITERAL_CHUNK != 0 {
        append!(*ts, "{}}});\n", context.indent);
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn admits_only_binding_free_scalar_tokens() {
        let candidates = [
            "null",
            "true",
            "false",
            "0",
            "123",
            "\n 42\t",
            "",
            "undefined",
            "NaN",
            "value",
            "null!",
            "null as unknown",
            "value = null",
            "await value",
            "0, call()",
            "`value`",
            "'value'",
            "[]",
            "{}",
            "0 // comment",
        ];
        assert_eq!(
            candidates.map(super::independent_literal),
            [
                true, true, true, true, true, true, false, false, false, false, false, false,
                false, false, false, false, false, false, false, false
            ]
        );
    }
}
