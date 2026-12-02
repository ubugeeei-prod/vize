//! HTML entity decoding for JS string emission.
//!
//! This reads the canonical L1 tokenizer entity rules so L2 text and static
//! prop emission preserve complete named-reference expansions.

use vize_l0::String;
use vize_l1::markup::entity::{DecodedEntity, EntityContext, decode_one};

/// Decode HTML entities exactly as the Vue template tokenizer does — the one
/// decoder every L2 consumer of authored text uses (DOM emission, and the
/// Patina markup facade reading merged text parts).
pub fn decode_html_entities(source: &str) -> String {
    decode_html_entities_inner(source, true)
}

/// Static SSR text. The DOM tokenizer turns `&amp;#40;` into `(`. The SSR
/// walker leaves that spelling as the text `&#40;`, which escapes back to
/// `&amp;#40;`.
pub fn decode_ssr_static_text(source: &str) -> String {
    decode_html_entities_inner(source, false)
}

fn decode_html_entities_inner(source: &str, escaped_parens: bool) -> String {
    decode_entities(source, EntityContext::Text, escaped_parens)
}

fn decode_entities(source: &str, context: EntityContext, escaped_parens: bool) -> String {
    if !source.contains('&') {
        return String::from(source);
    }

    let mut out = String::with_capacity(source.len());
    let mut rest = source;
    while !rest.is_empty() {
        let Some(ampersand) = rest.find('&') else {
            out.push_str(rest);
            break;
        };
        // An ASCII delimiter always falls on a UTF-8 character boundary.
        let (literal, reference) = rest.split_at(ampersand);
        out.push_str(literal);
        rest = reference;
        let decoded = if escaped_parens {
            decode_escaped_numeric_parenthesis(rest.as_bytes())
                .map(|(value, consumed)| (DecodedEntity::Numeric(value), consumed))
        } else {
            None
        };
        rest = push_decoded(
            &mut out,
            rest,
            decoded.or_else(|| decode_one(rest.as_bytes(), context)),
        );
    }
    out
}

/// Decode HTML entities in an authored attribute value with the tokenizer's
/// attribute-context rules (a legacy named reference followed by `=` or an
/// alphanumeric stays literal) — the same decoding the template parser
/// applies to every attribute value.
pub fn decode_html_attribute_entities(source: &str) -> String {
    decode_entities(source, EntityContext::Attribute, false)
}

/// Push one decoded reference, or else the next authored char, and return
/// the rest of `rest`. A reference spans ASCII bytes only, so it ends on a
/// char boundary.
fn push_decoded<'s>(
    out: &mut String,
    rest: &'s str,
    decoded: Option<(DecodedEntity, usize)>,
) -> &'s str {
    if let Some((entity, consumed)) = decoded
        && let Some(after) = rest.get(consumed..)
    {
        entity.for_each(|character| out.push(character));
        return after;
    }
    let mut chars = rest.chars();
    if let Some(ch) = chars.next() {
        out.push(ch);
    }
    chars.as_str()
}

fn decode_escaped_numeric_parenthesis(input: &[u8]) -> Option<(char, usize)> {
    const OPEN: &[u8] = b"&amp;#40;";
    const OPEN_PADDED: &[u8] = b"&amp;#040;";
    const CLOSE: &[u8] = b"&amp;#41;";
    const CLOSE_PADDED: &[u8] = b"&amp;#041;";
    if input.starts_with(OPEN) {
        Some(('(', OPEN.len()))
    } else if input.starts_with(OPEN_PADDED) {
        Some(('(', OPEN_PADDED.len()))
    } else if input.starts_with(CLOSE) {
        Some((')', CLOSE.len()))
    } else if input.starts_with(CLOSE_PADDED) {
        Some((')', CLOSE_PADDED.len()))
    } else {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::{decode_html_attribute_entities, decode_html_entities, decode_ssr_static_text};
    use vize_l0::cstr;

    #[test]
    fn decodes_named_entities_like_text_tokenization() {
        assert_eq!(decode_html_entities("&times;"), "\u{00d7}");
        assert_eq!(decode_html_entities("&timesX"), "\u{00d7}X");
        assert_eq!(decode_html_entities("&&amp;"), "&&");
    }

    #[test]
    fn applies_html_numeric_correction_table() {
        assert_eq!(decode_html_entities("&#128;"), "\u{20ac}");
        assert_eq!(decode_html_entities("&#55296;"), "\u{fffd}");
    }

    #[test]
    fn canonical_decoding_keeps_numeric_literal_and_context_rules() {
        let source = "&#0;|&#x110000;|&#xD800;|&#128;|&#999999999999999999999;|&#65x|&#x;|&unknown;|&amp=1|&timesX";
        let text = "�|�|�|€|�|Ax|&#x;|&unknown;|&=1|×X";
        let attribute = "�|�|�|€|�|Ax|&#x;|&unknown;|&amp=1|&timesX";
        assert_eq!(decode_html_entities(source), text);
        assert_eq!(decode_ssr_static_text(source), text);
        assert_eq!(decode_html_attribute_entities(source), attribute);
        assert_eq!(
            decode_html_entities("&amp;#40;&amp;#040;&amp;#41;&amp;#041;"),
            "(())"
        );
        for decode in [decode_ssr_static_text, decode_html_attribute_entities] {
            assert_eq!(decode("&amp;#40;&amp;#41;"), "&#40;&#41;");
        }
    }

    #[test]
    fn complete_named_reference_modules_match_pinned_vue() {
        use crate::targets::dom::artifact::{
            DomEmitMode, DomEmitOptions, emit_dom_source_with_options,
        };
        use vize_l0::Allocator;
        use vize_l1_to_l2::lower::LegacyCaps;

        let reference: serde_json::Value = serde_json::from_str(include_str!(
            "../../../../tests/fixtures/complete-entities-vue-3.5.35.json"
        ))
        .unwrap();
        assert_eq!(reference["compiler"]["version"], "3.5.35");
        let fixtures = reference["fixtures"].as_array().unwrap();
        assert_eq!(fixtures.len(), 5);
        for fixture in fixtures {
            let allocator = Allocator::new();
            let source = fixture["source"].as_str().unwrap();
            let actual = emit_dom_source_with_options(
                &allocator,
                source,
                LegacyCaps::VUE3,
                &DomEmitOptions {
                    mode: DomEmitMode::Module,
                    prefix_identifiers: true,
                    hoist_static: false,
                    comments: true,
                    ..DomEmitOptions::DEFAULT
                },
            )
            .unwrap();
            assert_eq!(
                actual.assembled().as_str(),
                fixture["code"].as_str().unwrap(),
                "{}",
                fixture["id"]
            );
        }
    }

    #[test]
    fn preserves_every_named_reference_expansion_in_both_contexts() {
        for (spelling, expansion) in htmlize::ENTITIES.entries() {
            let Ok(source) = core::str::from_utf8(spelling) else {
                panic!("named-reference spellings are UTF-8");
            };
            let Ok(expected) = core::str::from_utf8(expansion) else {
                panic!("named-reference expansions are UTF-8");
            };
            assert_eq!(decode_html_entities(source), expected, "text {source}");
            assert_eq!(
                decode_html_attribute_entities(source),
                expected,
                "attribute {source}"
            );
            assert_eq!(decode_ssr_static_text(source), expected, "SSR {source}");
        }
    }

    #[test]
    fn sparse_references_keep_unicode_and_context_specific_decoding() {
        let prefix = "雪😀<text ".repeat(4096);
        let suffix = " Ελληνικά😀 ".repeat(4096);
        let source = cstr!("{prefix}&amp;#40;&timesX|&amp;=|&#128;|&unknown;{suffix}");
        assert_eq!(
            decode_html_entities(&source),
            cstr!("{prefix}(×X|&=|€|&unknown;{suffix}")
        );
        assert_eq!(
            decode_ssr_static_text(&source),
            cstr!("{prefix}&#40;×X|&=|€|&unknown;{suffix}")
        );
        assert_eq!(
            decode_html_attribute_entities(&source),
            cstr!("{prefix}&#40;&timesX|&=|€|&unknown;{suffix}")
        );
    }
}
