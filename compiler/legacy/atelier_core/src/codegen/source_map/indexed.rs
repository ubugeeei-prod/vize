//! Incremental position resolution for explicitly selected dense source maps.

use super::{ResolvedSegment, Segment, SourceMapBuilder, encode_mappings};
use vize_shared_lib::{String, ToCompactString};

impl SourceMapBuilder {
    /// Serialize the same complete map as [`Self::finish`], using incremental
    /// UTF-16 position resolution for caller-selected dense maps.
    ///
    /// Raw/named segment order, equal-offset ties, names and byte-offset
    /// clamping are identical to `finish`. Nonmonotone source offsets are
    /// sorted as queries, resolved once, then restored to segment order.
    ///
    /// For `P` segments this uses `O(P)` additional transient query/position
    /// storage and `O(P log P + generated_code.len() + source_content.len())`
    /// work. The existing builder layout and `finish` path are unchanged.
    #[inline(never)]
    pub fn finish_indexed(
        mut self,
        generated_code: &str,
        filename: &str,
        source_content: &str,
    ) -> String {
        self.segments
            .sort_by_key(|segment| segment.generated_offset);
        let resolved = resolve_indexed(
            generated_code,
            source_content,
            &self.segments,
            &mut Work::default(),
        );
        let mappings = encode_mappings(&resolved);
        let names: Vec<&str> = self.names.iter().map(String::as_str).collect();
        let doc = serde_json::json!({
            "version": 3,
            "file": filename,
            "sources": [filename],
            "sourcesContent": [source_content],
            "names": names,
            "mappings": mappings.as_str(),
        });
        serde_json::to_string(&doc)
            .unwrap_or_default()
            .to_compact_string()
    }
}

// Counters measure the actual cursor work in finite controls. They are absent
// from production; this zero-sized argument adds no default builder fields.
#[derive(Default)]
struct Work {
    #[cfg(test)]
    generated_bytes: usize,
    #[cfg(test)]
    source_bytes: usize,
    #[cfg(test)]
    queries: usize,
    #[cfg(test)]
    boundary_backsteps: usize,
}

struct Cursor<'text> {
    text: &'text str,
    offset: usize,
    line: u32,
    column: u32,
}

impl<'text> Cursor<'text> {
    fn new(text: &'text str) -> Self {
        Self {
            text,
            offset: 0,
            line: 0,
            column: 0,
        }
    }

    fn advance(&mut self, target: usize, _generated: bool, _work: &mut Work) -> (u32, u32) {
        #[cfg(test)]
        {
            _work.queries += 1;
        }
        let mut target = target.min(self.text.len());
        // Exactly the existing clamp/floor behavior, including offsets inside
        // a Unicode scalar. At most three backsteps per query on valid UTF-8.
        while target > 0 && !self.text.is_char_boundary(target) {
            target -= 1;
            #[cfg(test)]
            {
                _work.boundary_backsteps += 1;
            }
        }
        for ch in self
            .text
            .get(self.offset..target)
            .unwrap_or_default()
            .chars()
        {
            #[cfg(test)]
            {
                if _generated {
                    _work.generated_bytes += ch.len_utf8();
                } else {
                    _work.source_bytes += ch.len_utf8();
                }
            }
            if ch == '\n' {
                self.line += 1;
                self.column = 0;
            } else {
                self.column += ch.len_utf16() as u32;
            }
        }
        self.offset = target;
        (self.line, self.column)
    }
}

fn resolve_indexed(
    code: &str,
    source: &str,
    segments: &[Segment],
    work: &mut Work,
) -> Vec<ResolvedSegment> {
    let mut source_queries: Vec<_> = segments
        .iter()
        .enumerate()
        .map(|(index, segment)| (segment.source_offset, index))
        .collect();
    source_queries.sort_by_key(|&(offset, _)| offset);
    let mut source_positions = vec![(0, 0); segments.len()];
    let mut source_cursor = Cursor::new(source);
    for (offset, index) in source_queries {
        let position = source_cursor.advance(offset as usize, false, work);
        if let Some(slot) = source_positions.get_mut(index) {
            *slot = position;
        }
    }
    let mut generated_cursor = Cursor::new(code);
    segments
        .iter()
        .zip(source_positions)
        .map(|(segment, source)| {
            let generated = generated_cursor.advance(segment.generated_offset as usize, true, work);
            ResolvedSegment {
                generated_line: generated.0,
                generated_column: generated.1,
                source_line: source.0,
                source_column: source.1,
                name: segment.name,
            }
        })
        .collect()
}

#[cfg(test)]
mod tests;
