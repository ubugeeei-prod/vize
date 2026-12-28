//! Parse-validated recovery for supported hard-keyword prop reads.
use super::{
    BindingRewrite, SpreadRewriteSegment, TemplateBindingAccess, compose,
    compose_diagnostic_prefixes, rewrite_reserved_spread_references,
    rewrite_reserved_with_segments,
};
use std::ops::Range;

const PREFIX: &str = "void (";

/// Reuse the standalone scanner's authored reference candidates. Only replace
/// the replacements necessary to make the scanner output parse, checking
/// both deterministic elimination orders and rejecting disagreement.
pub(super) fn normalize_hard_keyword_payload(
    expression: &str,
    bindings: &TemplateBindingAccess,
    scopes: &vize_semantic::ScopeChain,
) -> Option<BindingRewrite> {
    if !bindings.has_reserved_bindings()
        || !super::super::spread_reserved_props::has_reserved_name_candidate(expression, bindings)
    {
        return None;
    }
    let visible = bindings.unshadowed_reserved_bindings(scopes);
    let candidates = rewrite_reserved_with_segments(expression, &visible)?;
    let mut pending: Vec<_> = candidates
        .diagnostic_prefixes
        .iter()
        .filter_map(|span| {
            let name = expression.get(span.source.clone())?;
            // Contextual names can be lexical local bindings; their actual
            // semantic resolution happens after the hard-token normalization.
            if matches!(name, "as" | "from" | "of") {
                return None;
            }
            Some(span.source.clone())
        })
        .collect();
    pending.sort_by_key(|span| span.start);
    pending.dedup();
    // Valid input never enters recovery. Build the existing scanner's
    // normalized candidate once, then remove each unnecessary replacement.
    // A second verification ensures every retained replacement is necessary.
    // This is linear in authenticated occurrences with a hard budget, not a
    // combinatorial parser search. Invalid/ambiguous forms stay standalone.
    if pending.is_empty() || pending.len() > 4 || payload_parses(expression) {
        return None;
    }
    let mut selected = pending.clone();
    let initial = materialize(expression, &selected, &visible)??;
    if !payload_parses(initial.code.as_str()) {
        return None;
    }
    for index in (0..selected.len()).rev() {
        let mut trial = selected.clone();
        trial.remove(index);
        let candidate = materialize(expression, &trial, &visible)?;
        let input = candidate
            .as_ref()
            .map_or(expression, |row| row.code.as_str());
        if payload_parses(input) {
            selected = trial;
        }
    }
    // Test the reverse elimination too: different surviving sets are
    // ambiguous, and must keep the existing authored diagnostic owner.
    let mut reverse = pending;
    let mut index = 0;
    while index < reverse.len() {
        let mut trial = reverse.clone();
        trial.remove(index);
        let candidate = materialize(expression, &trial, &visible)?;
        let input = candidate
            .as_ref()
            .map_or(expression, |row| row.code.as_str());
        if payload_parses(input) {
            reverse = trial;
        } else {
            index += 1;
        }
    }
    if reverse != selected {
        return None;
    }
    let mut normalized = materialize(expression, &selected, &visible)??;
    if let Some(rest) = rewrite_reserved_spread_references(
        normalized.code.as_str(),
        bindings,
        scopes,
        bindings.scope_id(),
    ) {
        normalized = BindingRewrite {
            code: rest.code,
            segments: compose(&normalized.segments, &rest.segments),
            diagnostic_prefixes: compose_diagnostic_prefixes(
                &normalized.segments,
                &normalized.diagnostic_prefixes,
                &rest.segments,
                &rest.diagnostic_prefixes,
            ),
        };
    }
    Some(normalized)
}

fn materialize(
    source: &str,
    selected: &[Range<usize>],
    visible: &TemplateBindingAccess,
) -> Option<Option<BindingRewrite>> {
    if selected.is_empty() {
        return Some(None);
    }
    let mut code = crate::virtual_ts::TextBuf::default();
    let mut segments = Vec::new();
    let mut diagnostic_prefixes = Vec::new();
    let mut cursor = 0;
    for token in selected {
        if cursor < token.start {
            let start = code.len();
            code.push_str(source.get(cursor..token.start)?);
            segments.push(SpreadRewriteSegment {
                generated: start..code.len(),
                source: cursor..token.start,
            });
        }
        let normalized = rewrite_reserved_with_segments(source.get(token.clone())?, visible)?;
        let offset = code.len();
        code.push_str(normalized.code.as_str());
        for (target, rows) in [
            (&mut segments, normalized.segments),
            (&mut diagnostic_prefixes, normalized.diagnostic_prefixes),
        ] {
            target.extend(rows.into_iter().map(|row| SpreadRewriteSegment {
                generated: offset + row.generated.start..offset + row.generated.end,
                source: token.start + row.source.start..token.start + row.source.end,
            }));
        }
        cursor = token.end;
    }
    if cursor < source.len() {
        let start = code.len();
        code.push_str(source.get(cursor..)?);
        segments.push(SpreadRewriteSegment {
            generated: start..code.len(),
            source: cursor..source.len(),
        });
    }
    Some(Some(BindingRewrite {
        code: code.into_compact(),
        segments,
        diagnostic_prefixes,
    }))
}

/// Use the same validity decision for computed ownership and emission.
pub(crate) fn computed_payload_needs_repair(
    expression: &str,
    bindings: &TemplateBindingAccess,
    scopes: &vize_semantic::ScopeChain,
    scope: vize_semantic::ScopeId,
) -> bool {
    if expression.trim().is_empty() {
        return true;
    }
    let scoped = bindings.for_scope(scope);
    let incomplete = super::super::incomplete::computed_expression_needs_repair(expression);
    if incomplete {
        return normalize_hard_keyword_payload(expression, &scoped, scopes).is_none();
    }
    // Do not transfer an ambiguous hard-keyword expression from the
    // longstanding standalone owner. An otherwise valid input stays typed.
    scoped.has_reserved_bindings()
        && super::super::spread_reserved_props::has_reserved_name_candidate(expression, &scoped)
        && rewrite_reserved_with_segments(expression, &scoped.unshadowed_reserved_bindings(scopes))
            .is_some()
        && !payload_parses(expression)
        && normalize_hard_keyword_payload(expression, &scoped, scopes).is_none()
}

fn payload_parses(expression: &str) -> bool {
    let allocator = oxc_allocator::Allocator::default();
    let wrapped = vize_carton::cstr!("{PREFIX}{expression}\n);");
    let parsed =
        oxc_parser::Parser::new(&allocator, wrapped.as_str(), oxc_span::SourceType::ts()).parse();
    !parsed.panicked && parsed.diagnostics.is_empty()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scoped_keyword_recovery_is_bounded_and_valid_values_stay_unmodified() {
        let bindings = TemplateBindingAccess::from_props(
            ["class", "new", "true", "null", "default"]
                .into_iter()
                .map(Into::into)
                .collect(),
        );
        let scopes = vize_semantic::ScopeChain::default();
        for expression in [
            "state.label",
            "true",
            "null",
            "class {}",
            "new Date()",
            "holder.class",
            "'class'",
        ] {
            assert_eq!(
                normalize_hard_keyword_payload(expression, &bindings, &scopes).map(|row| row.code),
                None,
                "{expression}"
            );
        }
        assert_eq!(
            normalize_hard_keyword_payload("true ? class : new", &bindings, &scopes)
                .map(|row| row.code),
            Some("true ? props[\"class\"] : props[\"new\"]".into())
        );
        // More than four authenticated occurrences falls back without trying
        // any combination. The standalone owner remains responsible.
        let many = "class + new + default + class + new";
        assert_eq!(
            normalize_hard_keyword_payload(many, &bindings, &scopes).map(|row| row.code),
            None
        );
        assert_eq!(
            computed_payload_needs_repair(many, &bindings, &scopes, vize_semantic::ScopeId::ROOT),
            true
        );
    }
}
