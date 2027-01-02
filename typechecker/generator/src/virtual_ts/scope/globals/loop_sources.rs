//! Exact source occurrences for the public-instance loop-source projection.
//!
//! Croquis' historical UndefinedRefs fact relation locates each spelling at its
//! first occurrence. Keep that relation and its independent corpus oracle intact;
//! Canon needs each authored read to own a separate diagnostic and mapping.

use oxc_span::Span;
use vize_carton::{CompactString, FxHashMap, FxHashSet};
use vize_parser::patterns::attribute_source_span;
use vize_semantic::drawer::{
    AuthoredSourceOffsets, extract_identifier_refs_with_witness, extract_identifier_uses_checked,
};
use vize_semantic::{
    Croquis, ScopeData, ScopeId, UndefinedRef, analyzer::extract_identifier_refs_oxc,
};

/// Coordinates past the authored iterable can still be historical facts
/// from an expanding entity. Preserve the parent of a witnessed read before
/// a nested loop gets a chance to group or rebind it by offset alone.
#[derive(Default)]
pub(super) struct DecodedParents(Vec<(u32, CompactString, ScopeId)>);

impl DecodedParents {
    pub(super) fn collect(summary: &Croquis) -> Self {
        let mut result = Self::default();
        for scope in summary.scopes.iter() {
            let ScopeData::VFor(data) = scope.data() else {
                continue;
            };
            let (Some(span), Some(parent)) =
                (summary.scopes.v_for_source_span(scope.id), scope.parent())
            else {
                continue;
            };
            if data.source.len() <= span.len() {
                continue;
            }
            for read in extract_identifier_refs_oxc(&data.source) {
                // A read bound in the parent produces no undefined fact.
                // It must never claim a same-named fact at the decoded
                // coordinate, even when that byte belongs to another scope.
                if let Some(offset) = span.start.checked_add(read.offset)
                    && offset >= span.end
                    && !super::template_scope::is_visible_template_binding_in_scope(
                        summary, &read.name, parent,
                    )
                {
                    result.0.push((offset, read.name, parent));
                }
            }
        }
        result
    }

    pub(super) fn get(&self, reference: &UndefinedRef) -> Option<ScopeId> {
        self.0.iter().find_map(|(offset, name, parent)| {
            (*offset == reference.offset && *name == reference.name).then_some(*parent)
        })
    }
}

pub(super) fn authored_references(
    summary: &Croquis,
    references: Vec<UndefinedRef>,
    decoded: &DecodedParents,
    template: Option<&str>,
) -> Vec<UndefinedRef> {
    let mut result = Vec::with_capacity(references.len());
    let mut expanded = FxHashSet::default();
    for reference in &references {
        if decoded.get(reference).is_some() {
            result.push(reference.clone());
            continue;
        }
        let source = summary.scopes.iter().find_map(|scope| {
            let ScopeData::VFor(data) = scope.data() else {
                return None;
            };
            let span = summary.scopes.v_for_source_span(scope.id)?;
            let start = span.start;
            let end = start.checked_add(data.source.len() as u32)?;
            // An expanding HTML entity can push a decoded window into
            // the following element. Keep the original facts in that case:
            // only a window within the authored iterable may group reads.
            if end > span.end || reference.offset < start || reference.offset >= end {
                return None;
            }
            let template = template?;
            let source = data.source.as_str();
            let authored = match template.get(start as usize..end as usize) {
                Some(plain) if plain == source => plain,
                _ => template.get(start as usize..span.end as usize)?.trim_end(),
            };
            Some((scope.id, start, end, source, authored))
        });
        let Some((scope, start, end, source, authored)) = source else {
            result.push(reference.clone());
            continue;
        };
        if !expanded.insert(scope) {
            continue;
        }
        if authored != source {
            let original = references.iter().filter(|item| {
                start <= item.offset && item.offset < end && decoded.get(item).is_none()
            });
            if let Some(recovered) = recover_decoded(authored, source, start, original.clone()) {
                result.extend(recovered);
            } else {
                result.extend(original.cloned());
            }
            continue;
        }
        let unresolved: FxHashSet<_> = references
            .iter()
            .filter(|item| start <= item.offset && item.offset < end && decoded.get(item).is_none())
            .map(|item| item.name.as_str())
            .collect();
        let reads = extract_identifier_refs_oxc(source);
        // A refused or partial parse must preserve the original diagnostics.
        // Escaped identifiers have decoded names. Their widths are
        // recovered at emission after the complete parse succeeds.
        if extract_identifier_refs_with_witness(source).is_none()
            || unresolved
                .iter()
                .any(|name| !reads.iter().any(|read| read.name.as_str() == *name))
        {
            result.extend(
                references
                    .iter()
                    .filter(|item| {
                        start <= item.offset && item.offset < end && decoded.get(item).is_none()
                    })
                    .cloned(),
            );
            continue;
        }
        for read in reads {
            if unresolved.contains(read.name.as_str()) {
                result.push(UndefinedRef {
                    name: read.name,
                    offset: start + read.offset,
                    context: reference.context.clone(),
                });
            }
        }
    }
    result
}

/// A decoded attribute may shift even the first historical fact. Recover only
/// actual, complete free runtime tokens, with identical multiplicity and an
/// authenticated source window. Refuse the whole recovery if any name fails.
pub(super) fn recover_decoded<'a>(
    authored: &str,
    source: &str,
    start: u32,
    original: impl Iterator<Item = &'a UndefinedRef>,
) -> Option<Vec<UndefinedRef>> {
    // Authenticate once per expression, including every decoded byte. A stale or
    // truncated expression cannot borrow a plausible offset from another node.
    attribute_source_span(authored, source, Span::new(0, source.len() as u32))?;
    let mut counts = FxHashMap::default();
    for item in original {
        let entry = counts.entry(item.name.as_str()).or_insert((0usize, item));
        entry.0 += 1;
    }
    let checked: FxHashSet<_> = extract_identifier_uses_checked(source)?
        .into_iter()
        .map(|item| (item.name, item.offset))
        .collect();
    let allocator = oxc_allocator::Allocator::default();
    let expression = oxc_parser::Parser::new(&allocator, source, oxc_span::SourceType::ts())
        .parse_expression()
        .ok()?;
    let retained = vize_ast::JsExpression {
        ast: &expression,
        raw: source,
    };
    let runtime = vize_semantic::drawer::retained_expression_refs(&retained)?;
    let offsets = AuthoredSourceOffsets::attribute(authored);
    let mut result = Vec::new();
    for read in runtime {
        let Some((remaining, item)) = counts.get_mut(read.name.as_str()) else {
            continue;
        };
        if !checked.contains(&(read.name.clone(), read.span.start)) {
            return None;
        }
        let span = Span::new(
            offsets.offset(read.span.start),
            offsets.offset(read.span.end),
        );
        // Encoded identifiers require mapping their full authored token width
        // through emission as well. Do not synthesize a short range for them.
        if authored.get(span.start as usize..span.end as usize) != Some(read.name.as_str()) {
            return None;
        }
        *remaining = remaining.checked_sub(1)?;
        result.push(UndefinedRef {
            offset: start.checked_add(span.start)?,
            ..(*item).clone()
        });
    }
    result.sort_by_key(|reference| reference.offset);
    counts
        .values()
        .all(|(remaining, _)| *remaining == 0)
        .then_some(result)
}

#[cfg(test)]
mod tests {
    use super::recover_decoded;
    use vize_semantic::UndefinedRef;

    fn fact() -> UndefinedRef {
        UndefinedRef {
            name: "missing".into(),
            offset: 0,
            context: "template expression".into(),
        }
    }

    #[test]
    fn decoded_recovery_refuses_unwitnessed_or_incomplete_tokens() {
        for (authored, source, facts) in [
            (
                "[&#109;issing, missing]",
                "[missing, missing]",
                vec![fact(), fact()],
            ),
            (
                "[missing &amp;&amp; missing.]",
                "[missing && missing.]",
                vec![fact()],
            ),
            (
                "[missing &amp;&amp; missing]",
                "[missing && missing]",
                vec![fact()],
            ),
            (
                "[missing &amp;&amp; other]",
                "[missing && missing]",
                vec![fact(), fact()],
            ),
        ] {
            assert_eq!(
                recover_decoded(authored, source, 0, facts.iter()),
                None,
                "{authored}"
            );
        }
    }
}
