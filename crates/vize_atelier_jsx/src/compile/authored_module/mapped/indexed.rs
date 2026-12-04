//! Resolve dense map queries once, retaining each producer's token order.

use oxc_sourcemap::SourceMap;

use super::{JsxComponent, JsxDiagnostic, error};

pub(super) fn offsets(
    source: &str,
    components: &[JsxComponent],
    origins: &[crate::emission::RootSourceMap],
    maps: &[Option<SourceMap<'_>>],
) -> Result<Vec<Vec<(usize, usize)>>, JsxDiagnostic> {
    let mut resolved = Vec::with_capacity(maps.len());
    let mut source_queries = Vec::new();
    for (index, map) in maps.iter().enumerate() {
        let map = map
            .as_ref()
            .ok_or_else(|| error(0, 0, "missing JSX render source map"))?;
        let code = components
            .get(index)
            .and_then(|component| {
                component
                    .code()
                    .get(origins.get(index).map_or(0, |origin| origin.code_start)..)
            })
            .ok_or_else(|| error(0, 0, "invalid JSX backend map offset"))?;
        let mut generated_queries = Vec::new();
        for (ordinal, token) in map.get_source_view_tokens().enumerate() {
            generated_queries.push((token.get_dst_line(), token.get_dst_col(), ordinal));
            source_queries.push((token.get_src_line(), token.get_src_col(), index, ordinal));
        }
        let mut positions = vec![(0, 0); generated_queries.len()];
        generated_queries.sort_by_key(|&(line, column, _)| (line, column));
        let mut cursor = Cursor::new(code);
        for (line, column, ordinal) in generated_queries {
            let offset = cursor
                .offset(line, column)
                .ok_or_else(|| error(0, 0, "invalid generated UTF-16 source-map position"))?;
            let slot = positions
                .get_mut(ordinal)
                .ok_or_else(|| error(0, 0, "missing indexed JSX source-map position"))?;
            slot.0 = offset;
        }
        resolved.push(positions);
    }
    // Source positions can go backwards between tokens and roots. Sorting the
    // whole module's queries avoids rescanning its source for each component.
    source_queries.sort_by_key(|&(line, column, _, _)| (line, column));
    let mut cursor = Cursor::new(source);
    for (line, column, index, ordinal) in source_queries {
        let offset = cursor
            .offset(line, column)
            .ok_or_else(|| error(0, 0, "invalid authored UTF-16 source-map position"))?;
        let slot = resolved
            .get_mut(index)
            .and_then(|positions| positions.get_mut(ordinal))
            .ok_or_else(|| error(0, 0, "missing indexed JSX source-map position"))?;
        slot.1 = offset;
    }
    Ok(resolved)
}

/// Monotone inverse of the existing UTF-16 map-position reader. No table of
/// characters is retained: each text byte is consumed at most once, including
/// failed mid-surrogate queries followed by a later valid position.
struct Cursor<'text> {
    text: &'text str,
    offset: usize,
    line: u32,
    column: u32,
    #[cfg(test)]
    scanned_bytes: usize,
}

impl<'text> Cursor<'text> {
    fn new(text: &'text str) -> Self {
        Self {
            text,
            offset: 0,
            line: 0,
            column: 0,
            #[cfg(test)]
            scanned_bytes: 0,
        }
    }

    fn offset(&mut self, line: u32, column: u32) -> Option<usize> {
        while self.line < line {
            let newline = self.text.get(self.offset..)?.find('\n')?;
            self.offset += newline + 1;
            self.line += 1;
            self.column = 0;
            #[cfg(test)]
            {
                self.scanned_bytes += newline + 1;
            }
        }
        if self.line != line || column < self.column {
            return None;
        }
        while self.column < column {
            let ch = self.text.get(self.offset..)?.chars().next()?;
            if ch == '\n' {
                return None;
            }
            self.offset += ch.len_utf8();
            self.column += ch.len_utf16() as u32;
            #[cfg(test)]
            {
                self.scanned_bytes += ch.len_utf8();
            }
        }
        (self.column == column).then_some(self.offset)
    }
}

#[cfg(test)]
mod tests;
