//! Opt-in finite mappings. Ordinary render maps keep their original encoder.

use alloc::vec::Vec;
use vize_l0::{String, ToCompactString};

use super::super::EmitDocument;
use super::super::source_positions::{Segment, resolve_positions};
use super::{SourceMapBuilder, encode_vlq};

impl SourceMapBuilder {
    /// Finish a partial map with explicit generated offsets at which authored
    /// provenance ends. Mapped anchors win when both occur at the same offset.
    /// Unmapped segments carry only their generated column (ECMA-426).
    pub(crate) fn finish_partial(
        mut self,
        generated_code: &str,
        filename: &str,
        source_content: &str,
        unmapped: &[u32],
    ) -> String {
        let mut rows: Vec<(Segment, bool)> = self
            .segments
            .drain(..)
            .map(|segment| (segment, true))
            .chain(unmapped.iter().map(|offset| {
                (
                    Segment {
                        generated_offset: *offset,
                        source_offset: 0,
                        name: None,
                    },
                    false,
                )
            }))
            .collect();
        rows.sort_by_key(|(segment, mapped)| (segment.generated_offset, *mapped));
        // Keep exactly one segment at each offset, including a mapped anchor
        // replacing an interval's end when the next authored run starts there.
        rows.reverse();
        rows.dedup_by_key(|(segment, _)| segment.generated_offset);
        rows.reverse();
        let segments: Vec<_> = rows.iter().map(|(segment, _)| *segment).collect();
        let resolved = resolve_positions(
            generated_code.as_bytes(),
            source_content.as_bytes(),
            &segments,
        );
        let mut mappings = String::with_capacity(resolved.len() * 6);
        let (mut line, mut column) = (0u32, 0i64);
        let (mut source_line, mut source_column, mut name) = (0i64, 0i64, 0i64);
        let mut first = true;
        for (segment, (_, mapped)) in resolved.iter().zip(&rows) {
            while line < segment.generated_line {
                mappings.push(';');
                line += 1;
                column = 0;
                first = true;
            }
            if !first {
                mappings.push(',');
            }
            first = false;
            encode_vlq(&mut mappings, segment.generated_column as i64 - column);
            column = segment.generated_column as i64;
            if !mapped {
                continue;
            }
            encode_vlq(&mut mappings, 0);
            encode_vlq(&mut mappings, segment.source_line as i64 - source_line);
            encode_vlq(&mut mappings, segment.source_column as i64 - source_column);
            source_line = segment.source_line as i64;
            source_column = segment.source_column as i64;
            if let Some(index) = segment.name {
                encode_vlq(&mut mappings, index as i64 - name);
                name = index as i64;
            }
        }
        let names: Vec<_> = self.names.iter().map(String::as_str).collect();
        serde_json::to_string(&serde_json::json!({
            "version": 3,
            "file": filename,
            "sources": [filename],
            "sourcesContent": [source_content],
            "names": names,
            "mappings": mappings.as_str(),
        }))
        .unwrap_or_default()
        .to_compact_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // Independent test decoder: assertions distinguish a one-field gap from
    // a mapped segment and verify that gaps do not change source/name deltas.
    fn decode(map: &str) -> Vec<Vec<Vec<i64>>> {
        let document: serde_json::Value = serde_json::from_str(map).unwrap();
        document["mappings"]
            .as_str()
            .unwrap()
            .split(';')
            .map(|line| {
                if line.is_empty() {
                    return Vec::new();
                }
                line.split(',')
                    .map(|segment| {
                        let (mut values, mut number, mut shift) = (Vec::new(), 0u64, 0u32);
                        for byte in segment.bytes() {
                            let digit = match byte {
                                b'A'..=b'Z' => byte - b'A',
                                b'a'..=b'z' => byte - b'a' + 26,
                                b'0'..=b'9' => byte - b'0' + 52,
                                b'+' => 62,
                                b'/' => 63,
                                _ => panic!("invalid base64 digit"),
                            };
                            number |= ((digit & 31) as u64) << shift;
                            if digit & 32 == 0 {
                                let magnitude = (number >> 1) as i64;
                                values.push(if number & 1 == 0 {
                                    magnitude
                                } else {
                                    -magnitude
                                });
                                number = 0;
                                shift = 0;
                            } else {
                                shift += 5;
                            }
                        }
                        assert_eq!(shift, 0);
                        values
                    })
                    .collect()
            })
            .collect()
    }

    #[test]
    fn gaps_are_one_field_and_preserve_source_and_name_state() {
        let mut map = SourceMapBuilder::new();
        map.add_named(0, 0, "first");
        map.add_named(2, 4, "last");
        let json = map.finish_partial("a?b!", "file.tsrx", "α\nz🌸x", &[1, 3]);
        assert_eq!(
            decode(&json),
            vec![vec![
                vec![0, 0, 0, 0, 0],
                vec![1],
                vec![1, 0, 1, 1, 1],
                vec![1]
            ]]
        );
    }

    #[test]
    fn mapped_anchor_wins_an_adjacent_gap_and_offsets_use_utf16() {
        for ending in ["\n", "\r\n", "\r", "\u{2028}", "\u{2029}"] {
            let code = vize_l0::cstr!("🌸a{ending}雪x!");
            let source = vize_l0::cstr!("a{ending}🌸雪x");
            let mut map = SourceMapBuilder::new();
            map.add_named(
                code.find('x').unwrap(),
                source.find('x').unwrap() as u32,
                "old",
            );
            map.add_named(
                code.find('x').unwrap(),
                source.find('雪').unwrap() as u32,
                "latest",
            );
            let offset = code.find('x').unwrap() as u32;
            let json = map.finish_partial(&code, "file.tsrx", &source, &[offset, offset + 1]);
            let rows = decode(&json);
            assert!(rows[0].is_empty());
            assert_eq!(rows[1], vec![vec![1, 0, 1, 2, 1], vec![1]]);
        }
    }
}

impl EmitDocument {
    pub(crate) fn partial_source_map(&self, filename: &str, source: &str) -> String {
        use alloc::collections::BTreeSet;
        use core::cmp::Reverse;

        let links = self.links();
        let mut events = Vec::with_capacity(links.len() * 2);
        for (index, link) in links.iter().enumerate().filter(|(_, link)| link.segment) {
            let start = link.generated.start;
            let mut end = link.generated.end;
            if start == end || link.authored.start == link.authored.end {
                // A structural unit anchor owns the scalar at its position only.
                let Some(ch) = self
                    .as_str()
                    .get(start as usize..)
                    .and_then(|text| text.chars().next())
                else {
                    continue;
                };
                end = start + ch.len_utf8() as u32;
            }
            events.push((start, true, index, end - start));
            events.push((end, false, index, end - start));
        }
        events.sort_unstable_by_key(|(offset, starts, index, _)| (*offset, *starts, *index));
        let mut active = BTreeSet::new();
        let mut builder = SourceMapBuilder::new();
        let mut unmapped = Vec::new();
        let mut cursor = 0;
        while let Some(&(offset, _, _, _)) = events.get(cursor) {
            while let Some(&(_, starts, index, len)) =
                events.get(cursor).filter(|event| event.0 == offset)
            {
                let key = (len, Reverse(index));
                if starts {
                    active.insert(key);
                } else {
                    active.remove(&key);
                }
                cursor += 1;
            }
            match active
                .first()
                .and_then(|(_, Reverse(index))| links.get(*index))
            {
                Some(link) => match &link.name {
                    Some(name) => builder.add_named(offset as usize, link.authored.start, name),
                    None => builder.add_raw(offset as usize, link.authored.start),
                },
                None => unmapped.push(offset),
            }
        }
        builder.finish_partial(self.as_str(), filename, source, &unmapped)
    }
}
