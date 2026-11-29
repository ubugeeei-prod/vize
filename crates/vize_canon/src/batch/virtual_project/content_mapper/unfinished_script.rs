//! Projection of an SFC whose script does not parse.
//!
//! TypeScript reports a syntax error where its parser notices it. A script
//! that leaves a block, element or literal open is noticed only past its end,
//! so any generated code there is parsed as part of the script and its errors
//! have no authored position. Such a script is the last text of its virtual
//! module instead, copied verbatim: it gets the syntax errors, and positions,
//! of the same text in a plain module.
//!
//! TypeScript skips the semantic pass of a program with a syntax error, so a
//! command-line check loses nothing with the generated checks. An editor
//! still answers requests from them and keeps the full projection.

use std::ops::Range;

use oxc_span::SourceType;
use vize_atelier_sfc::{SfcDescriptor, SfcScriptBlock};
use vize_croquis::script_parser::with_shared_parse;
use vize_l0::String as CompactString;

use super::publish::TYPESCRIPT_NOCHECK_DIRECTIVE;
use super::{
    CONTENT_MAPPER_VIRTUAL_EXTENSION, ContentMapperDiagnostic, ContentMapperSpan,
    ContentMapperSpanKind, ContentMapperTransform, content_mapper_span_features,
};
use crate::authored_sfc::AuthoredSfc;

/// The virtual module that ends in the script that does not parse.
pub(super) struct UnfinishedScript {
    text: CompactString,
    extension: &'static str,
    mappings: Vec<ContentMapperSpan>,
}

impl UnfinishedScript {
    pub(super) fn into_transform(
        self,
        diagnostics: Vec<ContentMapperDiagnostic>,
    ) -> ContentMapperTransform {
        ContentMapperTransform {
            text: self.text,
            extension: self.extension,
            mappings: self.mappings,
            semantic_links: Vec::new(),
            diagnostic_directives: None,
            diagnostics,
        }
    }
}

/// Only for an SFC that has script syntax errors: it parses the scripts again
/// in the dialect the host reads them in.
pub(super) fn project(
    authored: &AuthoredSfc<'_>,
    source: &str,
    descriptor: &SfcDescriptor<'_>,
    unchecked_javascript: bool,
) -> Option<UnfinishedScript> {
    let blocks = || {
        [descriptor.script.as_ref(), descriptor.script_setup.as_ref()]
            .into_iter()
            .flatten()
    };
    // A plain TypeScript script may hold generic arrows and assertions that
    // TSX reads as elements.
    let (source_type, extension) = if blocks().all(is_plain_typescript) {
        (SourceType::ts(), ".ts")
    } else {
        (SourceType::tsx(), CONTENT_MAPPER_VIRTUAL_EXTENSION)
    };
    // A script the parser recovers from may still be valid to the host.
    let (mut ordered, unfinished): (Vec<_>, Vec<_>) = blocks().partition(|block| {
        !with_shared_parse(None, &block.content, source_type, |parsed| parsed.panicked)
    });
    if unfinished.is_empty() {
        return None;
    }
    ordered.extend(unfinished.iter().copied());

    let mut text = CompactString::default();
    if unchecked_javascript {
        text.push_str(TYPESCRIPT_NOCHECK_DIRECTIVE);
    }
    if !blocks().any(|block| block.content.contains("export default")) {
        text.push_str(crate::virtual_ts::ERROR_COMPONENT_STUB);
    }
    let mut mappings = Vec::new();
    for (index, block) in ordered.iter().enumerate() {
        if index != 0 {
            end_block(&mut text, &mut mappings);
        }
        push_block(authored, source, block, &mut text, &mut mappings)?;
    }
    Some(UnfinishedScript {
        text,
        extension,
        mappings,
    })
}

fn is_plain_typescript(block: &SfcScriptBlock<'_>) -> bool {
    block
        .lang
        .as_deref()
        .is_some_and(|lang| matches!(lang, "ts" | "mts" | "cts"))
}

/// Keep the next block out of the previous one's last statement. An error the
/// previous block is noticed to have here stays at its end.
fn end_block(text: &mut CompactString, mappings: &mut Vec<ContentMapperSpan>) {
    text.push('\n');
    if let Some(ContentMapperSpan([_, length, original, ..])) = mappings.last().copied() {
        mappings.push(ContentMapperSpan([
            text.len(),
            1,
            original + length - 1,
            1,
            ContentMapperSpanKind::Atom as usize,
            0,
        ]));
        text.push(';');
    }
    text.push('\n');
}

/// Copy a block verbatim, or refuse a block whose text was not authored.
fn push_block(
    authored: &AuthoredSfc<'_>,
    source: &str,
    block: &SfcScriptBlock<'_>,
    text: &mut CompactString,
    mappings: &mut Vec<ContentMapperSpan>,
) -> Option<()> {
    let content: &str = &block.content;
    if content.is_empty() {
        return Some(());
    }
    let original: Range<usize> =
        authored.to_authored(block.loc.start..block.loc.start + content.len());
    if source.get(original.clone())? != content {
        return None;
    }
    let start = text.len();
    text.push_str(content);
    let kind = ContentMapperSpanKind::Verbatim;
    mappings.push(ContentMapperSpan([
        start,
        content.len(),
        original.start,
        original.len(),
        kind as usize,
        content_mapper_span_features(text, start, kind),
    ]));
    Some(())
}
