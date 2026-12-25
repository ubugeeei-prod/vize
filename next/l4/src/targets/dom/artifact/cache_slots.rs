//! Cache-slot renumbering.

use crate::targets::dom::artifact::buf::DomLinks;
use alloc::vec::Vec as StdVec;

use vize_shared_lib::{ToCompactString, string_builder::TextBuf};

use super::EmitCx;

/// The shipped codegen allocates a cache slot each time it *prints* one,
/// so in its output the first appearance of `_cache[n]` runs 0, 1, 2, …
/// in text order. This lane renders slot bodies in source order and
/// prints them in the slot object's order, so a body authored before a
/// named `<template #x>` takes its number first and prints second. The
/// recorded sites carry the exact digit positions, so the numbering is
/// re-derived here without moving a byte of anything else.
///
/// The map must cover every allocated slot: a site the emit forgot to
/// record would keep its old number while its neighbours moved, so a
/// short map leaves the output untouched rather than corrupting it.
pub(super) fn renumber<L: DomLinks>(cx: &mut EmitCx<'_, L>) {
    if cx.cache_sites.is_empty() {
        return;
    }
    cx.cache_sites
        .sort_unstable_by_key(|(offset, order_key, _)| (*order_key, *offset));
    let mut order: StdVec<u32> = StdVec::new();
    for (_, _, slot) in cx.cache_sites.iter() {
        if !order.contains(slot) {
            order.push(*slot);
        }
    }
    if order.len() != cx.once_cache_index as usize {
        return;
    }
    if order.iter().copied().eq(0..cx.once_cache_index) {
        return;
    }
    let renumbered = |slot: u32| -> u32 {
        order
            .iter()
            .position(|seen| *seen == slot)
            .unwrap_or(slot as usize) as u32
    };
    cx.cache_sites
        .sort_unstable_by_key(|(offset, _, _)| *offset);
    let mut out = TextBuf::with_capacity(cx.buf.code.len());
    let mut cursor = 0usize;
    // Sites are recorded offsets of ASCII slot numbers; one that does not
    // slice the buffer leaves the code as emitted.
    for (offset, _, slot) in cx.cache_sites.iter().copied() {
        let Some(chunk) = cx.buf.code.as_str().get(cursor..offset) else {
            return;
        };
        out.push_str(chunk);
        let width = slot.to_compact_string().len();
        out.push_str(renumbered(slot).to_compact_string().as_str());
        cursor = offset + width;
    }
    let Some(tail) = cx.buf.code.as_str().get(cursor..) else {
        return;
    };
    out.push_str(tail);
    cx.buf.code = out;
    if L::RECORDING {
        shift_links(cx, &renumbered);
    }
}

/// Move the links past each renumbered slot by the change in its width.
#[cold]
#[inline(never)]
fn shift_links<L: DomLinks>(cx: &mut EmitCx<'_, L>, renumbered: &dyn Fn(u32) -> u32) {
    let mut shifts: StdVec<(u32, i64)> = StdVec::new();
    let mut total = 0i64;
    for (offset, _, slot) in cx.cache_sites.iter().copied() {
        let before = slot.to_compact_string().len();
        let after = renumbered(slot).to_compact_string().len();
        if before != after {
            total += i64::try_from(after).unwrap_or(0) - i64::try_from(before).unwrap_or(0);
            let end = u32::try_from(offset + before).unwrap_or(u32::MAX);
            shifts.push((end, total));
        }
    }
    if shifts.is_empty() {
        return;
    }
    cx.buf.remap_links(|at| {
        let passed = shifts.partition_point(|(end, _)| *end <= at);
        let shift = passed
            .checked_sub(1)
            .and_then(|last| shifts.get(last))
            .map_or(0, |(_, total)| *total);
        u32::try_from(i64::from(at) + shift).unwrap_or(at)
    });
}
