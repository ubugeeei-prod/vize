//! Report and edit targets of API v2 rules, resolved to authored bytes.
//!
//! A target names a record and narrows it to one static attribute, one
//! interpolation part, or a range of the target's `value`. A range counts
//! UTF-16 code units, as JavaScript indexes strings, and is accepted only
//! when that value is the exact authored text, so it maps to the source
//! byte for byte. The host owns every resulting span.

use serde_json::Value;
use vize_l0::Span;

use super::field;
use crate::plugin_batch::document::{PluginDocument, PluginNode};

/// The authored span `target` names in `document`.
pub(super) fn resolve<'d>(
    document: &'d PluginDocument,
    target: &Value,
) -> Result<(&'d PluginNode, Span), &'static str> {
    let node = field(target, "node")
        .as_u64()
        .and_then(|id| usize::try_from(id).ok())
        .and_then(|id| document.nodes.get(id))
        .ok_or("a report names a node the document lacks")?;
    let attribute = match target.get("attribute") {
        Some(name) => Some(name.as_str().ok_or("attribute must be a string")?),
        None => None,
    };
    let part = match target.get("part") {
        Some(part) => Some(
            part.as_u64()
                .and_then(|part| usize::try_from(part).ok())
                .ok_or("part must be an index")?,
        ),
        None => None,
    };
    // The span the target covers and, for a range, its value and where
    // that value was authored.
    let (span, value) = match (attribute, part) {
        (Some(_), Some(_)) => return Err("a target names an attribute and a part"),
        (None, Some(part)) => {
            let span = document
                .part_span(node, part)
                .ok_or("a report names a part the interpolation lacks")?;
            let value = document
                .interpolation_parts(node)
                .and_then(|parts| parts.into_iter().nth(part))
                .map(|part| (span, part.value));
            (span, value)
        }
        (attribute, None) => {
            let span = node
                .report_span(attribute)
                .ok_or("a report names a static attribute the node lacks")?;
            let value = node
                .value_span
                .zip(node.value.clone())
                .filter(|_| attribute.is_none());
            (span, value)
        }
    };
    let Some(range) = target.get("range") else {
        return Ok((node, span));
    };
    let (value_span, value) =
        value.ok_or("a range needs a target whose value has an authored span")?;
    let authored = document
        .source
        .get(value_span.start as usize..value_span.end as usize)
        .filter(|authored| *authored == value.as_str())
        .ok_or("a range needs a value that is its authored text")?;
    let bounds = range
        .as_array()
        .filter(|bounds| bounds.len() == 2)
        .and_then(|bounds| Some((bounds.first()?.as_u64()?, bounds.get(1)?.as_u64()?)))
        .ok_or("range must be [start, end]")?;
    let start =
        utf16_to_utf8(authored, bounds.0).ok_or("range start is not a character boundary")?;
    let end = utf16_to_utf8(authored, bounds.1).ok_or("range end is not a character boundary")?;
    if start > end {
        return Err("range must be [start, end]");
    }
    Ok((
        node,
        Span::new(value_span.start + start, value_span.start + end),
    ))
}

/// The UTF-8 offset of UTF-16 offset `units` in `text`, on a character boundary.
fn utf16_to_utf8(text: &str, units: u64) -> Option<u32> {
    let mut counted = 0u64;
    for (offset, character) in text.char_indices() {
        if counted == units {
            return u32::try_from(offset).ok();
        }
        counted += character.len_utf16() as u64;
        if counted > units {
            return None;
        }
    }
    (counted == units).then(|| u32::try_from(text.len()).ok())?
}

#[cfg(test)]
mod tests {
    use super::utf16_to_utf8;

    #[test]
    fn utf16_offsets_map_to_utf8_boundaries_only() {
        let text = "a日😀b";
        assert_eq!(utf16_to_utf8(text, 0), Some(0));
        assert_eq!(utf16_to_utf8(text, 1), Some(1));
        assert_eq!(utf16_to_utf8(text, 2), Some(4));
        assert_eq!(utf16_to_utf8(text, 3), None);
        assert_eq!(utf16_to_utf8(text, 4), Some(8));
        assert_eq!(utf16_to_utf8(text, 5), Some(9));
        assert_eq!(utf16_to_utf8(text, 6), None);
    }
}
