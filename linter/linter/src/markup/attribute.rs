//! [`MarkupAttribute`]: a written attribute.

use super::l2::L2Markup;
use super::l2::surface::{attr_span, attr_value, token_range};
use super::{l2_range, loc_to_range};
use crate::ir::ByteRange;
use std::marker::PhantomData;
use vize_ast::AttributeNode;
use vize_ir_l2::op::Attribute;

#[derive(Clone, Copy)]
enum MarkupAttributeInner<'a> {
    Relief(&'a AttributeNode<'a>),
    L2 {
        attribute: &'a Attribute<'a>,
        doc: &'a L2Markup<'a>,
    },
    Surface {
        attr: &'a vize_ir_l1::markup::Attribute<'a>,
        doc: &'a L2Markup<'a>,
        name: &'a str,
    },
}

/// Static attribute view.
#[derive(Clone, Copy)]
pub struct MarkupAttribute<'a> {
    inner: MarkupAttributeInner<'a>,
    _marker: PhantomData<&'a ()>,
}

impl<'a> MarkupAttribute<'a> {
    const fn from_inner(inner: MarkupAttributeInner<'a>) -> Self {
        Self {
            inner,
            _marker: PhantomData,
        }
    }

    pub(super) const fn from_relief(node: &'a AttributeNode) -> Self {
        Self::from_inner(MarkupAttributeInner::Relief(node))
    }

    pub(super) const fn from_l2(attribute: &'a Attribute<'a>, doc: &'a L2Markup<'a>) -> Self {
        Self::from_inner(MarkupAttributeInner::L2 { attribute, doc })
    }

    pub(super) const fn from_surface(
        attr: &'a vize_ir_l1::markup::Attribute<'a>,
        doc: &'a L2Markup<'a>,
    ) -> Self {
        Self::from_inner(MarkupAttributeInner::Surface {
            attr,
            doc,
            name: attr.name.text,
        })
    }

    pub(super) const fn from_authored(
        attr: &'a vize_ir_l1::markup::Attribute<'a>,
        doc: &'a L2Markup<'a>,
        name: &'a str,
    ) -> Self {
        Self::from_inner(MarkupAttributeInner::Surface { attr, doc, name })
    }

    /// Attribute name as written in source.
    #[inline]
    pub fn name(&self) -> &str {
        match self.inner {
            MarkupAttributeInner::Relief(node) => node.name,
            MarkupAttributeInner::L2 { attribute, .. } => attribute.name,
            MarkupAttributeInner::Surface { name, .. } => name,
        }
    }

    /// Configured legacy hooks match the actual Relief node name, even when a
    /// caller canonicalized it while retaining its original source range.
    /// L2 retains the complete source spelling when it is available.
    pub(super) fn lint_header_name<'s>(
        &'s self,
        source: &'s str,
        name_range: ByteRange,
    ) -> &'s str {
        if let MarkupAttributeInner::Relief(node) = self.inner {
            return node.name;
        }
        match source.get(name_range.start as usize..name_range.end as usize) {
            Some(name) if !name.is_empty() => name,
            _ => self.name(),
        }
    }

    /// Whether this attribute matches a normalized HTML attribute name.
    #[inline]
    pub fn name_eq(&self, expected: &str) -> bool {
        self.name().eq_ignore_ascii_case(expected)
    }

    /// Attribute value when statically present.
    pub fn value(&self) -> Option<&'a str> {
        match self.inner {
            MarkupAttributeInner::Relief(node) => node.value.as_ref().map(|value| value.content),
            MarkupAttributeInner::L2 { attribute, doc } => {
                attribute.value.map(|value| doc.decode_attribute(value))
            }
            MarkupAttributeInner::Surface { attr, doc, .. } => {
                attr_value(attr).map(|value| doc.decode_attribute(value))
            }
        }
    }

    /// Prefer the exact authored literal for headers. JSX fallback Relief values
    /// retain entities while Vue Relief values are cooked; the parser-owned value
    /// span lets either lane decode the original literal exactly once.
    pub(super) fn lint_header_value<'s>(&'s self, source: &'s str) -> (Option<&'s str>, bool) {
        if let MarkupAttributeInner::Relief(node) = self.inner
            && let Some(value) = &node.value
            && let Some(raw) =
                source.get(value.loc.span.start as usize..value.loc.span.end as usize)
            && (!raw.is_empty() || value.content.is_empty())
        {
            let literal = raw
                .strip_prefix('"')
                .and_then(|text| text.strip_suffix('"'))
                .or_else(|| {
                    raw.strip_prefix('\'')
                        .and_then(|text| text.strip_suffix('\''))
                })
                .unwrap_or(raw);
            return (Some(literal), false);
        }
        (self.value(), self.value_is_decoded())
    }

    pub(super) fn value_is_decoded(&self) -> bool {
        match self.inner {
            MarkupAttributeInner::Relief(_) => true,
            MarkupAttributeInner::L2 { doc, .. } | MarkupAttributeInner::Surface { doc, .. } => {
                doc.decodes_attribute_values()
            }
        }
    }

    /// Whether the attribute value is dynamic.
    pub fn is_dynamic(&self) -> bool {
        false
    }

    /// Attribute byte range.
    pub fn range(&self) -> ByteRange {
        match self.inner {
            MarkupAttributeInner::Relief(node) => loc_to_range(&node.loc),
            MarkupAttributeInner::L2 { attribute, .. } => l2_range(attribute.span),
            MarkupAttributeInner::Surface { attr, doc, .. } => {
                l2_range(attr_span(doc.source, attr))
            }
        }
    }

    /// Byte range of the authored attribute name.
    pub fn name_range(&self) -> ByteRange {
        match self.inner {
            MarkupAttributeInner::Relief(node) => loc_to_range(&node.name_loc),
            MarkupAttributeInner::L2 { attribute, .. } => ByteRange::new(
                attribute.span.start,
                attribute.span.start + attribute.name.len() as u32,
            ),
            MarkupAttributeInner::Surface { attr, doc, .. } => token_range(doc.source, &attr.name),
        }
    }
}
