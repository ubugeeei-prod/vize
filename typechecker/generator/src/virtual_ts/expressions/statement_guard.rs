//! Authored condition emission for a nested v-if guard.

use super::{
    reserved_props::{map_rewritten_template_binding, rewrite_reserved_template_binding},
    ts_suppression_comments::expression_source_for_typecheck,
};
use crate::virtual_ts::scope::{append_chained_vif_condition_open, append_chained_vif_guard_close};
use crate::virtual_ts::template_binding_access::TemplateBindingAccess;
use crate::virtual_ts::{VizeMapping, helpers::generated_text_range};
use vize_carton::{CompactString, FxHashSet, append, profile};
use vize_semantic::croquis::{TemplateExpression, TemplateExpressionKind};
use vize_semantic::drawer::{
    EventHandlerExpression, classify_event_handler, extract_identifier_refs_checked,
};

pub(crate) fn guarded_callback_reads(expr: &TemplateExpression) -> Vec<CompactString> {
    let Some(guard) = expr.vif_guard.as_deref() else {
        return Vec::new();
    };
    if expr.kind != TemplateExpressionKind::VOn
        || !matches!(
            classify_event_handler(expr.content.as_str()),
            EventHandlerExpression::Callback { .. }
        )
    {
        return Vec::new();
    }
    let Some(callback_reads) = extract_identifier_refs_checked(expr.content.as_str()) else {
        return Vec::new();
    };
    let Some(guard_reads) = extract_identifier_refs_checked(guard) else {
        return Vec::new();
    };
    let guarded: FxHashSet<_> = guard_reads.into_iter().map(|read| read.name).collect();
    let mut emitted = FxHashSet::default();
    callback_reads
        .into_iter()
        .filter_map(|read| {
            (guarded.contains(&read.name) && emitted.insert(read.name.clone())).then_some(read.name)
        })
        .collect()
}

pub(super) fn generate_vif_guard_expression(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut Vec<VizeMapping>,
    expr: &TemplateExpression,
    template_binding_access: &TemplateBindingAccess,
    template_offset: u32,
    indent: &str,
    checks: super::TemplateValueChecks<'_>,
) {
    let guard = expr.vif_guard.as_deref().unwrap_or_default();
    let src_start = (template_offset + expr.start) as usize;
    let src_end = (template_offset + expr.end) as usize;
    let expression = profile!(
        "canon.virtual_ts.expression.strip_comments",
        expression_source_for_typecheck(expr.content.as_str())
    );
    let trimmed_expression = expression.as_ref().trim();
    let rewritten_expression =
        rewrite_reserved_template_binding(trimmed_expression, template_binding_access);
    let generated_expression = rewritten_expression
        .as_ref()
        .map_or_else(|| expression.as_ref(), |s| s.as_str());
    let trimmed_guard = guard.trim();
    let rewritten_guard = rewrite_reserved_template_binding(trimmed_guard, template_binding_access);
    let generated_guard = rewritten_guard
        .as_ref()
        .map_or_else(|| guard, |s| s.as_str());
    let isolated_guard = super::incomplete::isolate_incomplete_expression(generated_guard);
    // A repaired guard may only carry an enclosing condition's error.
    if isolated_guard.is_owned()
        && super::incomplete::isolate_incomplete_expression(generated_expression).is_owned()
    {
        crate::virtual_ts::repaired_values::record(expr.start, expr.end);
    }
    let authored_guard = generated_guard;
    let generated_guard = isolated_guard.as_str();
    let mapping_needle = if generated_guard.contains(generated_expression) {
        generated_expression
    } else {
        generated_guard
    };

    // Fold the enclosing levels into the surrounding guard chain; only the
    // authored condition is written (and reported) here.
    let chained = (!isolated_guard.is_owned())
        .then(|| {
            append_chained_vif_condition_open(ts, indent, generated_guard, "Narrowing-only guard")
        })
        .flatten();
    let (gen_stmt_start, gen_stmt_end) = match &chained {
        Some(range) => (range.start, range.end),
        None => {
            let start = ts.len();
            append!(*ts, "{indent}if ({generated_guard}) {{\n");
            (start, ts.len())
        }
    };
    if isolated_guard.is_owned() {
        // The guard also repeats the enclosing conditions. Only bytes kept
        // from this condition are its own.
        if let Some((generated, authored)) =
            isolated_guard.retained_within(authored_guard, expr.content.as_str())
        {
            let start = gen_stmt_start + indent.len() + "if (".len();
            mappings.push(VizeMapping {
                gen_range: start + generated.start..start + generated.end,
                src_range: src_start + authored..src_end,
                sub_spans: Vec::new(),
            });
        }
    } else {
        let segment = ts.get(gen_stmt_start..gen_stmt_end).unwrap_or_default();
        // Unlike ordinary value emission, these folded guards retain authored
        // comments in the predicate. The stripped expression cannot locate its
        // owner, so the old fallback mapped a wrapper (or an enclosing guard)
        // onto the authored span. Authenticate the raw last term and point at
        // its actual bytes instead, without changing the predicate's text.
        let raw_range = if rewritten_expression.is_none()
            && expression.as_ref() != expr.content.as_str()
            && checks.template_source.is_some_and(|source| {
                source.get(expr.start as usize..expr.end as usize) == Some(expr.content.as_str())
            }) {
            authored_guard_range(
                segment,
                generated_guard,
                expr.content.as_str(),
                gen_stmt_start,
            )
        } else {
            None
        };
        mappings.push(VizeMapping {
            gen_range: raw_range
                .unwrap_or_else(|| generated_text_range(segment, mapping_needle, gen_stmt_start)),
            src_range: src_start..src_end,
            sub_spans: Vec::new(),
        });
    }
    map_rewritten_template_binding(
        ts,
        mappings,
        gen_stmt_start,
        src_start + expression.len() - expression.trim_start().len(),
        trimmed_expression,
        template_binding_access,
    );
    append!(
        *ts,
        "{indent}  // @vize-map: expr -> {src_start}:{src_end}\n",
    );
    if let Some(slot_reads) = checks.slot_condition_reads {
        slot_reads.append(ts, expr, template_binding_access, indent);
    }
    if chained.is_some() {
        append_chained_vif_guard_close(ts, indent);
    } else {
        append!(*ts, "{indent}}}\n");
    }
}

/// Locate only the final, byte-identical authored condition, not an enclosing
/// occurrence or a synthetic wrapper. This is the emitter's two closing
/// parentheses (the guard term and the generated if condition).
fn authored_guard_range(
    segment: &str,
    guard: &str,
    authored: &str,
    generated_start: usize,
) -> Option<std::ops::Range<usize>> {
    guard
        .strip_suffix(')')?
        .strip_suffix(authored)?
        .strip_suffix('(')?;
    let prefix = segment.strip_suffix(")) {\n")?.strip_suffix(authored)?;
    prefix.strip_suffix('(')?;
    let start = generated_start + prefix.len();
    Some(start..start + authored.len())
}

#[cfg(test)]
mod tests {
    use super::authored_guard_range;

    #[test]
    fn raw_condition_mapping_owns_only_the_exact_final_term() {
        let authored = "/* 雪 */ state.missing";
        let guard = vize_carton::cstr!("({authored}) && ({authored})");
        let segment = vize_carton::cstr!("  if ({guard}) {{\n");
        let offset = 13;
        let expected_start = offset + "  if ((".len() + authored.len() + ") && (".len();
        assert_eq!(
            authored_guard_range(segment.as_str(), guard.as_str(), authored, offset),
            Some(expected_start..expected_start + authored.len())
        );

        let separate = vize_carton::cstr!("  else if (({authored})) {{\n");
        let own_start = offset + "  else if ((".len();
        assert_eq!(
            authored_guard_range(separate.as_str(), guard.as_str(), authored, offset),
            Some(own_start..own_start + authored.len())
        );

        for (wrong_segment, wrong_guard) in [
            (segment.as_str(), "(other) && (state.missing)"),
            ("  if ((state.missing)) {\n", guard.as_str()),
            ("  if ((/* 雪 */ state.missing) {\n", guard.as_str()),
            (
                "  if ((/* 雪 */ state.missing)) as boolean {\n",
                guard.as_str(),
            ),
        ] {
            assert_eq!(
                authored_guard_range(wrong_segment, wrong_guard, authored, offset),
                None
            );
        }
    }
}
