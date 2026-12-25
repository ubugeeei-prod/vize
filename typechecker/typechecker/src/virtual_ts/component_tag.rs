//! Tag anchors use retained parser coordinates and authored template bytes.
//! Component binding names may instead be generated aliases or `:is` values.

use std::cell::RefCell;
use std::ops::Range;
use vize_semantic::croquis::ComponentUsage;
use vize_shared_lib::{FxHashMap, Span};

#[derive(Default)]
struct ClosingTags {
    source: (usize, usize),
    ranges: FxHashMap<u32, Span>,
}

thread_local! {
    static CLOSING_TAGS: RefCell<ClosingTags> = RefCell::default();
}

#[cfg(any(feature = "native", test))]
pub(crate) struct ClosingTagScope(ClosingTags);
#[cfg(any(feature = "native", test))]
impl Drop for ClosingTagScope {
    fn drop(&mut self) {
        CLOSING_TAGS.with(|current| {
            current.replace(std::mem::take(&mut self.0));
        });
    }
}

#[cfg(any(feature = "native", test))]
pub(crate) fn bind_closing_tags(source: &str, ranges: FxHashMap<u32, Span>) -> ClosingTagScope {
    ClosingTagScope(CLOSING_TAGS.with(|current| {
        current.replace(ClosingTags {
            source: (source.as_ptr() as usize, source.len()),
            ranges,
        })
    }))
}

pub(super) fn source_range(
    template: Option<&str>,
    offset: u32,
    usage: &ComponentUsage,
) -> Option<Range<usize>> {
    let start = usage.start as usize;
    let opening = template?
        .get(start..usage.end as usize)?
        .strip_prefix('<')?;
    let len = opening
        .bytes()
        .position(|byte| byte.is_ascii_whitespace() || matches!(byte, b'/' | b'>'))
        .unwrap_or(opening.len());
    if len == 0 {
        return None;
    }
    let start = (offset as usize).checked_add(start)?.checked_add(1)?;
    Some(start..start.checked_add(len)?)
}

/// The original parser's matching component end tag, for this exact source.
pub(super) fn closing_source_range(
    template: Option<&str>,
    offset: u32,
    usage: &ComponentUsage,
) -> Option<Range<usize>> {
    let template = template?;
    let name = template.get(source_range(Some(template), 0, usage)?)?;
    let span = CLOSING_TAGS.with(|current| {
        let current = current.borrow();
        (current.source == (template.as_ptr() as usize, template.len()))
            .then(|| current.ranges.get(&usage.start).copied())
            .flatten()
    })?;
    if template.get(span.start as usize..span.end as usize)? != name {
        return None;
    }
    let start = (offset as usize).checked_add(span.start as usize)?;
    Some(start..start.checked_add(name.len())?)
}
