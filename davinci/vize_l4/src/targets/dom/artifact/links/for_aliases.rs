//! `v-for` alias links for a composed map, found after the render function
//! is written.
//!
//! A map composed into a Vue file's maps each loop alias the render function
//! spells as authored (`renderList(items, (item, index) => …)`) to its own
//! template bytes. The emitter writes the aliases right after the loop
//! source, whose expression links the recording already holds, so the
//! aliases are located from those links and the finished render code: the
//! emitter itself writes them as it does without a map.
//!
//! Every function here is `#[inline]` and only the recording entry calls
//! it.

use alloc::vec::Vec;

use vize_l0::Span;
use vize_l2::op::{Op, Region};

use super::{UNAUTHORED, alias_spans};
use crate::write::SpanLink;

/// A loop of the template: its source's authored range, and its value, key
/// and index aliases (`None` when not authored; [`UNAUTHORED`] when
/// authored but mapped to nothing).
#[derive(Debug, Clone, Copy)]
pub(in crate::targets::dom::artifact) struct ForSource {
    source: Span,
    aliases: [Option<Span>; 3],
}

/// Every loop under `region`, in document order.
#[inline]
pub(in crate::targets::dom::artifact) fn collect(
    source: &str,
    region: &Region<'_>,
    loops: &mut Vec<ForSource>,
) {
    vize_l0::ensure_sufficient_stack(|| collect_ops(source, region, loops));
}

#[inline]
fn collect_ops(source: &str, region: &Region<'_>, loops: &mut Vec<ForSource>) {
    for op in &region.ops {
        match op {
            Op::For(for_op) => {
                let binding = &for_op.binding;
                let [value, key, index] = alias_spans(source, binding);
                loops.push(ForSource {
                    source: binding.source.span(),
                    aliases: [
                        Some(value),
                        binding.key.is_some().then_some(key),
                        binding.index.is_some().then_some(index),
                    ],
                });
                for region in for_op.regions() {
                    collect(source, region, loops);
                }
            }
            Op::Element(element) => collect(source, &element.children, loops),
            Op::Component(component) => collect(source, &component.children, loops),
            Op::If(if_op) => {
                for branch in &if_op.branches {
                    collect(source, &branch.region, loops);
                }
            }
            Op::RenderExpr(host)
            | Op::RenderSlotProbeOnce(host)
            | Op::DefaultSlotValue(host)
            | Op::SlotObjectProperties(host) => {
                for part in &host.regions {
                    collect(source, &part.region, loops);
                }
            }
            Op::OriginalFor(for_op) => collect(source, &for_op.region, loops),
            Op::Slot(slot) => collect(source, &slot.fallback, loops),
            Op::And(and) => collect(source, &and.region, loops),
            Op::Text(_)
            | Op::Interpolation(_)
            | Op::ChildValue(_)
            | Op::SlotProbeLate(_)
            | Op::SlotProbeOnce(_)
            | Op::Comment(_) => {}
        }
    }
}

/// The alias links of every written loop, each with the count of `links`
/// written before it, appended to `composed`, which stays in emission
/// order.
#[inline]
pub(in crate::targets::dom::artifact) fn compose(
    source: &str,
    code: &str,
    links: &[SpanLink],
    loops: &mut [ForSource],
    composed: &mut Vec<(usize, SpanLink)>,
) {
    if loops.is_empty() {
        return;
    }
    let before = composed.len();
    loops.sort_by_key(|found| found.source.start);
    let mut at = 0;
    while let Some(link) = links.get(at) {
        let first = loops.partition_point(|found| found.source.start < link.authored.start);
        let Some(found) = loops
            .iter()
            .skip(first)
            .take_while(|found| found.source.start == link.authored.start)
            .find(|found| found.source == link.authored)
        else {
            at += 1;
            continue;
        };
        // The source's links: its whole expression and the identifiers
        // inside it. The aliases follow its last byte.
        let mut end = link.generated.end;
        let mut next = at + 1;
        while let Some(inner) = links.get(next)
            && inner.generated.start < end
            && inner.authored.start >= found.source.start
            && inner.authored.end <= found.source.end
        {
            end = end.max(inner.generated.end);
            next += 1;
        }
        push_aliases(source, code, end as usize, found, next, composed);
        at = next;
    }
    if composed.len() > before {
        composed.sort_by_key(|(index, link)| (*index, link.generated.start));
    }
}

/// The aliases written after a loop source ending at `end`:
/// `, (value, key, index) =>`.
#[inline]
fn push_aliases(
    source: &str,
    code: &str,
    end: usize,
    found: &ForSource,
    index: usize,
    composed: &mut Vec<(usize, SpanLink)>,
) {
    let Some(mut rest) = code.get(end..).and_then(|rest| rest.strip_prefix(", (")) else {
        return;
    };
    let mut at = end + 3;
    for alias in found.aliases.iter().flatten() {
        let authored = (*alias != UNAUTHORED)
            .then(|| source.get(alias.start as usize..alias.end as usize))
            .flatten()
            .filter(|authored| {
                rest.strip_prefix(authored)
                    .is_some_and(|after| after.starts_with([',', ')']))
            });
        let len = authored.map_or_else(|| alias_len(rest), str::len);
        if authored.is_some() {
            let start = at as u32;
            composed.push((
                index,
                SpanLink {
                    generated: Span::new(start, start + len as u32),
                    authored: *alias,
                    name: None,
                    segment: true,
                },
            ));
        }
        let Some(after) = rest.get(len..).and_then(|after| after.strip_prefix(", ")) else {
            return;
        };
        at += len + 2;
        rest = after;
    }
}

/// The length of the rewritten alias `text` starts with: up to its first
/// top-level `,` or `)`, past brackets and string literals.
#[inline]
fn alias_len(text: &str) -> usize {
    let mut depth = 0u32;
    let mut quote = None;
    let mut escaped = false;
    for (at, byte) in text.bytes().enumerate() {
        if let Some(open) = quote {
            if escaped {
                escaped = false;
            } else if byte == b'\\' {
                escaped = true;
            } else if byte == open {
                quote = None;
            }
            continue;
        }
        match byte {
            b'\'' | b'"' | b'`' => quote = Some(byte),
            b'(' | b'[' | b'{' => depth += 1,
            b')' if depth == 0 => return at,
            b',' if depth == 0 => return at,
            b')' | b']' | b'}' => depth = depth.saturating_sub(1),
            _ => {}
        }
    }
    text.len()
}
