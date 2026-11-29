//! Typed projections of an authored literal.
//!
//! One bound value can be emitted more than once: a component prop is checked
//! against its declared type, passed to the component's props call, and read by
//! a bare `void (value)` statement. Every copy owns the same authored bytes, but
//! only the first two supply the contextual type a literal completes against.

use std::ops::Range;

use tower_lsp::lsp_types;
use vize_l0::line_index::LineBreaks;

use super::CanonicalVirtualDocument;
use crate::ide::position_to_offset;
use crate::utils::position::make_range;

/// A generated copy that repeats its authored bytes exactly.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct LiteralProjection {
    /// Post-rewrite range in the generated document.
    generated: Range<usize>,
    authored: Range<usize>,
}

impl LiteralProjection {
    /// The generated caret of an authored offset inside this projection.
    pub(crate) fn position(
        &self,
        document: &CanonicalVirtualDocument,
        source_offset: usize,
    ) -> (u32, u32) {
        let offset = self.generated.start + source_offset - self.authored.start;
        LineBreaks::Lsp.offset_to_position(&document.virtual_result.code, offset)
    }

    /// A single-line generated edit range in authored coordinates.
    pub(crate) fn authored_edit_range(
        &self,
        document: &CanonicalVirtualDocument,
        source: &str,
        range: lsp_types::Range,
    ) -> Option<lsp_types::Range> {
        let code = &document.virtual_result.code;
        let start = position_to_offset(code, range.start.line, range.start.character)?;
        let end = position_to_offset(code, range.end.line, range.end.character)?;
        if start < self.generated.start || start > end || end > self.generated.end {
            return None;
        }
        let authored = |offset: usize| {
            let offset = self.authored.start + offset - self.generated.start;
            LineBreaks::Lsp.offset_to_position(source, offset)
        };
        let ((line, character), (end_line, end_character)) = (authored(start), authored(end));
        (line == end_line).then(|| make_range(line, character, end_line, end_character))
    }
}

/// The projections that hold the authored literal under `source_offset`,
/// strongest contextual type first.
///
/// The last typed projection is the whole props call, which instantiates a
/// generic component and discriminates a union of props. The first is the check
/// of that one prop, which also knows the component's public attributes. A
/// context-free read comes last: it has an answer only for a literal whose type
/// is settled inside the expression.
///
/// Only byte-identical projections qualify. A row for a synthetic key covers
/// the same authored value without containing the literal at all.
pub(crate) fn canonical_literal_projections(
    document: &CanonicalVirtualDocument,
    source: &str,
    source_offset: usize,
) -> [Option<LiteralProjection>; 3] {
    let result = &document.virtual_result;
    let (mut call, mut check, mut read) = (None, None, None);
    for (generated, authored) in result.source_mappings.iter().flat_map(|mapping| {
        mapping
            .sub_spans
            .iter()
            .map(|span| (&span.gen_range, &span.src_range))
            .chain(std::iter::once((&mapping.gen_range, &mapping.src_range)))
    }) {
        if !authored.contains(&source_offset) || generated.len() != authored.len() {
            continue;
        }
        let map = &result.import_source_map;
        let start = map.get_virtual_offset(generated.start as u32) as usize;
        let end = map.get_virtual_offset(generated.end as u32) as usize;
        if result.code.get(start..end) != source.get(authored.clone()) {
            continue;
        }
        let projection = LiteralProjection {
            generated: start..end,
            authored: authored.clone(),
        };
        if is_context_free(&result.code, start) {
            read.get_or_insert(projection);
        } else if check.is_none() {
            check = Some(projection);
        } else if check.as_ref() != Some(&projection) {
            call = Some(projection);
        }
    }
    [call, check, read]
}

/// Whether the projection at `start` is the operand of a generated read
/// statement, which gives its expression no contextual type.
fn is_context_free(code: &str, start: usize) -> bool {
    code.get(..start)
        .is_some_and(|before| before.ends_with("void ("))
}

#[cfg(test)]
mod tests {
    use super::canonical_literal_projections;
    use crate::ide::corsa_support::canonical_dependency_tests::host_document;
    use tower_lsp::lsp_types::Url;

    const SOURCE: &str = r#"<script setup lang="ts">
import Child from './Child.vue';
declare function t(key: string): string;
</script>
<template>
  <Child :kind="'prop'" />
  <p v-if="t('branch')" :title="t('native')" @click="t('handler')">{{ t('text') }}</p>
  <p v-tip="'directive'" />
</template>
"#;

    /// The generated text between its line start and the projected caret.
    fn lines(needle: &str) -> Vec<String> {
        let uri = Url::parse("file:///workspace/App.vue").expect("uri");
        let document = host_document(&uri, SOURCE);
        let offset = SOURCE.find(needle).expect("needle") + 1;
        canonical_literal_projections(&document, SOURCE, offset)
            .iter()
            .flatten()
            .map(|projection| {
                let code = &document.virtual_result.code;
                let (line, character) = projection.position(&document, offset);
                let caret = crate::ide::position_to_offset(code, line, character).expect("caret");
                let before = code.get(..caret).expect("caret boundary");
                let line = before.rsplit('\n').next().expect("line");
                let opening = line.trim_start();
                [opening, code.get(caret..caret + 2).expect("literal")].concat()
            })
            .collect()
    }

    #[test]
    fn a_bound_prop_orders_the_props_call_the_prop_check_and_the_bare_read() {
        assert_eq!(
            lines("'prop'"),
            [
                "\"kind\": 'pr",
                "const __vize_prop_check_0_kind: __Child_0_prop_kind = 'pr",
                "void ('pr",
            ]
        );
    }

    #[test]
    fn a_position_projected_once_is_asked_once() {
        let native = "const __vize_native_prop_check_60: $NativeElementProp<$NativeElement<\"p\">, \"title\"> = (t('na";
        let directive =
            "__vize_directive_check_127(null!, { ...__vizeDirectiveBindingRest, value: ('di";
        let cases = [
            ("'branch'", "if ((t('br"),
            ("'native'", native),
            ("'handler'", "t('ha"),
            ("'text'", "void (t('te"),
            ("'directive'", directive),
        ];
        assert_eq!(
            cases.map(|(needle, _)| lines(needle)),
            cases.map(|(_, expected)| [String::from(expected)].to_vec()),
        );
    }
}
