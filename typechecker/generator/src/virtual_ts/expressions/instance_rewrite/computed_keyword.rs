//! Parse-validated recovery for supported hard-keyword prop reads.
use super::{
    BindingRewrite, SpreadRewriteSegment, TemplateBindingAccess, compose,
    compose_diagnostic_prefixes, rewrite_reserved_spread_references,
    rewrite_reserved_with_segments,
};

/// A raw hard keyword is not a JS value reference, so the semantic AST
/// pass cannot see it. Preserve the standalone emitter's supported spelling
/// only when the leading token is a known binding, the original fails to
/// parse, and replacing that single token yields a valid expression.
pub(super) fn normalize_hard_keyword_payload(
    expression: &str,
    bindings: &TemplateBindingAccess,
    scopes: &vize_semantic::ScopeChain,
) -> Option<BindingRewrite> {
    if !bindings.has_reserved_bindings() {
        return None;
    }
    let name_len = expression
        .bytes()
        .take_while(|byte| super::super::reserved_props::is_identifier_continue(*byte))
        .count();
    let name = expression.get(..name_len)?;
    if !crate::virtual_ts::helpers::is_reserved_identifier(name)
        || !bindings.contains(name)
        || payload_parses(expression)
    {
        return None;
    }
    let visible = bindings.unshadowed_reserved_bindings(scopes);
    let mut normalized = rewrite_reserved_with_segments(name, &visible)?;
    let tail = expression.get(name_len..)?;
    let generated_start = normalized.code.len();
    if !tail.is_empty() {
        normalized.code = vize_carton::cstr!("{}{tail}", normalized.code);
        normalized.segments.push(SpreadRewriteSegment {
            generated: generated_start..normalized.code.len(),
            source: name_len..expression.len(),
        });
    }
    if !payload_parses(normalized.code.as_str()) {
        return None;
    }
    // Only normalize the leading hard token. Other authored names now
    // have a real AST, so their lexical and template scope rules apply.
    let Some(rest) = rewrite_reserved_spread_references(
        normalized.code.as_str(),
        bindings,
        scopes,
        bindings.scope_id(),
    ) else {
        return Some(normalized);
    };
    Some(BindingRewrite {
        code: rest.code,
        segments: compose(&normalized.segments, &rest.segments),
        diagnostic_prefixes: compose_diagnostic_prefixes(
            &normalized.segments,
            &normalized.diagnostic_prefixes,
            &rest.segments,
            &rest.diagnostic_prefixes,
        ),
    })
}

fn payload_parses(expression: &str) -> bool {
    let allocator = oxc_allocator::Allocator::default();
    let wrapped = vize_carton::cstr!("void ({expression}\n);");
    let parsed =
        oxc_parser::Parser::new(&allocator, wrapped.as_str(), oxc_span::SourceType::ts()).parse();
    !parsed.panicked && parsed.diagnostics.is_empty()
}

/// Use the same validity decision for computed ownership and emission.
pub(crate) fn computed_payload_needs_repair(
    expression: &str,
    bindings: &TemplateBindingAccess,
    scopes: &vize_semantic::ScopeChain,
    scope: vize_semantic::ScopeId,
) -> bool {
    expression.trim().is_empty()
        || (super::super::incomplete::computed_expression_needs_repair(expression)
            && normalize_hard_keyword_payload(expression, &bindings.for_scope(scope), scopes)
                .is_none())
}
