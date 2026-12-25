//! A finished map's links as byte offsets, for a composing compile.

use super::{SourceMapBuilder, floor_char_boundary};

/// The segments of `builder` as `(generated, source)` byte offsets in the
/// order and at the char boundaries [`SourceMapBuilder::finish`] resolves
/// them, without encoding a map: what decoding the finished map back to byte
/// offsets gives.
#[inline]
pub fn into_points(
    mut builder: SourceMapBuilder,
    generated_code: &str,
    source_content: &str,
) -> Vec<(usize, usize)> {
    builder.segments.sort_by_key(|s| s.generated_offset);
    let clamp = |text: &str, offset: usize| floor_char_boundary(text, offset.min(text.len()));
    builder
        .segments
        .iter()
        .map(|seg| {
            (
                clamp(generated_code, seg.generated_offset as usize),
                clamp(source_content, seg.source_offset as usize),
            )
        })
        .collect()
}
