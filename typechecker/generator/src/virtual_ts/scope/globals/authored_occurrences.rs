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
