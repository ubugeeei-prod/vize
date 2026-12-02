//! Tag layout consumes the L1 formatter-profile lexical visitor.

use super::TemplateFormatter;
use crate::template::{
    attributes::ParsedAttribute,
    directives::normalize_attribute_with_vue_version,
    helpers::{byte_at, is_whitespace, parse_closing_tag},
};
use vize_l0::{String, ToCompactString};
use vize_l1::markup::{VueDirectives, htmlish::format::visit_opening_tag};

impl TemplateFormatter<'_> {
    /// Build layout attributes from original L1 tag events without another parse.
    pub(super) fn parse_opening_tag(
        &self,
        text: &str,
        start: usize,
        depth: usize,
    ) -> Option<(String, Vec<ParsedAttribute>, bool, usize)> {
        let mut attrs = Vec::new();
        let tag = visit_opening_tag(text, start, &VueDirectives, |attribute| {
            let value = attribute.value.map(ToCompactString::to_compact_string);
            let (name, value, priority, indent_multiline_value, owns_value_lines, order_sensitive) =
                normalize_attribute_with_vue_version(
                    attribute.name,
                    value,
                    self.options,
                    self.vue_version,
                    depth + self.base_depth,
                );
            attrs.push(ParsedAttribute {
                name,
                value,
                priority,
                original_index: attrs.len(),
                indent_multiline_value,
                owns_value_lines,
                order_sensitive,
            });
        })?;
        Some((
            tag.name.to_compact_string(),
            attrs,
            tag.self_closing,
            tag.end,
        ))
    }

    /// Return the end of an immediately following matching closing tag.
    #[inline]
    pub(super) fn parse_immediate_empty_closing_tag(
        &self,
        text: &str,
        start: usize,
        tag_name: &str,
    ) -> Option<usize> {
        let source = text.as_bytes();
        let len = source.len();
        let mut pos = start;

        while pos < len && is_whitespace(byte_at(source, pos)) {
            pos += 1;
        }

        if pos + 1 >= len || byte_at(source, pos) != b'<' || byte_at(source, pos + 1) != b'/' {
            return None;
        }

        let (closing_tag_name, end_pos) = parse_closing_tag(text, pos)?;
        if closing_tag_name == tag_name {
            Some(end_pos)
        } else {
            None
        }
    }

    /// Return the end of the closing tag when an element prints as `></tag>`.
    ///
    /// Ordinary elements collapse a whitespace-only child; raw-text elements
    /// copy their content verbatim, so only a truly empty one qualifies.
    #[inline]
    pub(super) fn empty_element_close(
        &self,
        text: &str,
        start: usize,
        tag_name: &str,
        whitespace_significant: bool,
    ) -> Option<usize> {
        if !whitespace_significant {
            return self.parse_immediate_empty_closing_tag(text, start, tag_name);
        }
        if text.as_bytes().get(start..start + 2) != Some(b"</".as_slice()) {
            return None;
        }
        let (closing_tag_name, end_pos) = parse_closing_tag(text, start)?;
        (closing_tag_name == tag_name).then_some(end_pos)
    }
}
