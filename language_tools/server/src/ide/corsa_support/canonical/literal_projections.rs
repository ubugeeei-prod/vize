//! Typed projections of an authored literal.
//!
//! One bound value can be emitted more than once: a component prop is checked
//! against its declared type, passed to the component's props call, and read by
//! a bare `void (value)` statement. Every copy owns the same authored bytes, but
//! only the first two supply the contextual type a literal completes against.

use std::ops::Range;

use tower_lsp::lsp_types;
use vize_shared_lib::line_index::LineBreaks;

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

/// Where the literal under an authored caret is projected.
#[derive(Debug, Default)]
pub(crate) struct LiteralProjections {
    /// The projection with the authoritative contextual type.
    pub(crate) primary: Option<LiteralProjection>,
    /// A context-free read, kept only when it can know what the primary cannot.
    pub(crate) fallback: Option<LiteralProjection>,
}

/// Choose the projection that answers for the literal under `source_offset`.
///
/// The props call types a value as the component receives it: it instantiates
/// a generic component and discriminates a union of props. An entry that wraps
/// its value (`aria-*`) is not a plain member of that call and only repeats the
/// literal, so the check of that one prop answers instead.
///
/// The bare read adds nothing to either, with one exception: TypeScript types
/// the right operand of `??` and `||` by the left one when it has no contextual
/// type, and that answer is lost behind a declared `string`.
///
/// Only byte-identical projections qualify. A row for a synthetic key covers
/// the same authored value without containing the literal at all.
pub(crate) fn canonical_literal_projections(
    document: &CanonicalVirtualDocument,
    source: &str,
    source_offset: usize,
) -> LiteralProjections {
    let (mut call, mut check, mut read) = (None, None, None);
    for projection in exact_projections(document, source, source_offset) {
        let before = document
            .virtual_result
            .code
            .get(..projection.generated.start)
            .unwrap_or_default();
        let slot = if before.ends_with("void (") {
            &mut read
        } else if before.ends_with("\": ") {
            &mut call
        } else {
            &mut check
        };
        slot.get_or_insert(projection);
    }
    let Some(primary) = call.or(check) else {
        return LiteralProjections {
            primary: read,
            fallback: None,
        };
    };
    let defaulted = source
        .get(primary.authored.start..source_offset)
        .is_some_and(|before| before.contains("??") || before.contains("||"));
    LiteralProjections {
        primary: Some(primary),
        fallback: read.filter(|_| defaulted),
    }
}

/// The exact projection a known generated caret lies in.
pub(crate) fn canonical_projection_at(
    document: &CanonicalVirtualDocument,
    source: &str,
    source_offset: usize,
    caret: (u32, u32),
) -> Option<LiteralProjection> {
    exact_projections(document, source, source_offset)
        .find(|projection| projection.position(document, source_offset) == caret)
}

fn exact_projections<'a>(
    document: &'a CanonicalVirtualDocument,
    source: &'a str,
    source_offset: usize,
) -> impl Iterator<Item = LiteralProjection> + 'a {
    let result = &document.virtual_result;
    result
        .source_mappings
        .iter()
        .flat_map(|mapping| {
            mapping
                .sub_spans
                .iter()
                .map(|span| (&span.gen_range, &span.src_range))
                .chain(std::iter::once((&mapping.gen_range, &mapping.src_range)))
        })
        .filter(move |(generated, authored)| {
            authored.contains(&source_offset) && generated.len() == authored.len()
        })
        .filter_map(move |(generated, authored)| {
            let map = &result.import_source_map;
            let start = map.get_virtual_offset(generated.start as u32) as usize;
            let end = map.get_virtual_offset(generated.end as u32) as usize;
            let exact = result.code.get(start..end) == source.get(authored.clone());
            exact.then(|| LiteralProjection {
                generated: start..end,
                authored: authored.clone(),
            })
        })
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
  <Child :kind="t('a') ?? 'defaulted'" :aria-live="'aria'" />
</template>
"#;

    /// The generated text between its line start and the projected caret.
    fn lines(needle: &str) -> Vec<String> {
        let uri = Url::parse("file:///workspace/App.vue").expect("uri");
        let document = host_document(&uri, SOURCE);
        let offset = SOURCE.find(needle).expect("needle") + 1;
        let projections = canonical_literal_projections(&document, SOURCE, offset);
        [projections.primary, projections.fallback]
            .into_iter()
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
    fn a_bound_prop_is_asked_once_through_its_props_call() {
        assert_eq!(lines("'prop'"), ["\"kind\": 'pr"]);
    }

    #[test]
    fn a_wrapped_aria_entry_is_asked_once_through_its_prop_check() {
        assert_eq!(
            lines("'aria'"),
            ["const __vize_prop_check_1_aria_live: __Child_1_prop_aria_live = 'ar"]
        );
    }

    #[test]
    fn a_defaulting_operand_keeps_the_bare_read() {
        assert_eq!(
            lines("'defaulted'"),
            ["\"kind\": t('a') ?? 'de", "void (t('a') ?? 'de"]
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
