//! Exact identity geometry for borrowed source slices, without an AST walk.
use super::EmitDocument;
use crate::write::source_map::SourceMapBuilder;
use vize_l0::String;

impl EmitDocument {
    /// Expand exact copied ranges only while serializing a requested map.
    /// The byte equality is checked against the actual original source. Rewritten
    /// expressions retain their explicit originating anchors rather than acquiring
    /// a fabricated linear offset. Ordinary source_map() behavior is unchanged.
    pub fn source_map_with_copies(&self, filename: &str, source: &str) -> String {
        let mut builder = SourceMapBuilder::new();
        for link in self.links.iter().filter(|link| link.segment) {
            let output = self
                .text
                .get(link.generated.start as usize..link.generated.end as usize);
            let input = source.get(link.authored.start as usize..link.authored.end as usize);
            if let Some((text, _)) = output
                .zip(input)
                .filter(|(output, input)| !output.is_empty() && output == input)
            {
                for (offset, _) in text.char_indices() {
                    let to = link.generated.start as usize + offset;
                    let from = link.authored.start + offset as u32;
                    match (&link.name, offset) {
                        (Some(name), 0) => builder.add_named(to, from, name),
                        _ => builder.add_raw(to, from),
                    }
                }
            } else {
                match &link.name {
                    Some(name) => {
                        builder.add_named(link.generated.start as usize, link.authored.start, name)
                    }
                    None => builder.add_raw(link.generated.start as usize, link.authored.start),
                }
            }
        }
        builder.finish(&self.text, filename, source)
    }
}
