//! Recover distinct authored offsets from repeated historical undefined facts.

use vize_carton::{FxHashMap, FxHashSet};
use vize_semantic::drawer::{extract_identifier_refs_oxc, extract_identifier_uses_checked};
use vize_semantic::{Croquis, UndefinedRef};

/// Croquis retains one row per unresolved read but may anchor every occurrence
/// of the same spelling within an expression at its first offset. Recover the
/// exact positions only when a complete matching source slice and the number
/// of parsed value references agree with the original facts.
pub(super) fn expand(
    summary: &Croquis,
    references: Vec<UndefinedRef>,
    template: Option<&str>,
) -> Vec<UndefinedRef> {
    let Some(template) = template else {
        return references;
    };
    let mut counts = FxHashMap::default();
    for reference in &references {
        *counts
            .entry((reference.name.as_str(), reference.offset))
            .or_insert(0usize) += 1;
    }
    let mut expanded = FxHashSet::default();
    let mut result = Vec::with_capacity(references.len());
    for reference in &references {
        let key = (reference.name.as_str(), reference.offset);
        let expected = counts.get(&key).copied().unwrap_or(1);
        if expected == 1 {
            result.push(reference.clone());
            continue;
        }
        if !expanded.insert(key) {
            continue;
        }
        let offsets = summary.template_expressions.iter().find_map(|expr| {
            let source = expr.content.as_str();
            if reference.offset < expr.start
                || reference.offset >= expr.end
                || template.get(expr.start as usize..expr.end as usize) != Some(source)
            {
                return None;
            }
            // The original walker includes assignment targets and excludes
            // type-only references. Require a witnessed use at each offset.
            let uses = extract_identifier_uses_checked(source)?
                .into_iter()
                .filter(|item| item.name == reference.name)
                .map(|item| item.offset)
                .collect::<FxHashSet<_>>();
            let mut offsets = extract_identifier_refs_oxc(source)
                .into_iter()
                .filter(|read| read.name == reference.name)
                .filter(|read| uses.contains(&read.offset))
                .filter_map(|read| {
                    let start = read.offset as usize;
                    let end = start.checked_add(read.name.len())?;
                    (source.get(start..end) == Some(read.name.as_str()))
                        .then_some(expr.start + read.offset)
                })
                .collect::<Vec<_>>();
            offsets.sort_unstable();
            offsets.dedup();
            (offsets.len() == expected && offsets.first() == Some(&reference.offset))
                .then_some(offsets)
        });
        if let Some(offsets) = offsets {
            result.extend(offsets.into_iter().map(|offset| UndefinedRef {
                offset,
                ..reference.clone()
            }));
        } else {
            // Do not invent positions for incomplete, transformed or non-expression
            // input. The original fact still owns its existing diagnostic.
            result.push(reference.clone());
        }
    }
    result
}

/// An unresolved read in a v-bind value has a decoded offset. Like loop
/// sources, repeated reads can all point to the first occurrence. Preserve
/// the semantic facts and recover only the instance checks' source locations.
pub(super) fn recover_bindings(
    summary: &Croquis,
    template: &str,
    references: &mut [UndefinedRef],
    decoded: &super::loop_sources::DecodedParents,
) {
    if references.is_empty() || !template.contains('&') {
        return;
    }
    let mut values = summary
        .template_expressions
        .iter()
        .filter_map(|expr| {
            if expr.kind != vize_semantic::TemplateExpressionKind::VBind {
                return None;
            }
            let authored = template.get(expr.start as usize..expr.end as usize)?;
            // An expanding entity can place a decoded offset beyond its owner.
            (expr.content.len() < authored.len() && authored.contains('&'))
                .then_some((expr, authored))
        })
        .peekable();
    if values.peek().is_none() {
        return;
    }

    // Index once without reordering declarations. A decoded loop source
    // may have spilled into the following attribute's source window.
    let mut index: Vec<_> = references
        .iter_mut()
        .filter(|item| decoded.get(item).is_none())
        .map(|item| (item.offset, item))
        .collect();
    index.sort_by_key(|(offset, _)| *offset);
    for (expr, authored) in values {
        let start = index.partition_point(|(offset, _)| *offset < expr.start);
        let end = index.partition_point(|(offset, _)| *offset < expr.end);
        let Some(items) = index.get_mut(start..end).filter(|items| !items.is_empty()) else {
            continue;
        };
        let original = items.iter().map(|(_, item)| &**item);
        if let Some(recovered) =
            super::loop_sources::recover_decoded(authored, &expr.content, expr.start, original)
        {
            for ((_, item), read) in items.iter_mut().zip(recovered) {
                **item = read;
            }
        }
    }
}
