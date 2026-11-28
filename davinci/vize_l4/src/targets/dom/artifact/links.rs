//! Authored ranges the emitter links generated tokens to, and the
//! [`EmitCx`] spellings of the linked writes.
//!
//! Each helper writes exactly the bytes of the plain write it replaces; the
//! link work behind it runs only for a recording sink.

use vize_l0::Span;
use vize_l2::op::Op;
use vize_l2::op::Region;

use super::EmitCx;
use super::buf::DomLinks;
use vize_l0::general::quoted_name::{KeySpelling, key_spelling};

/// The range of text the template does not author: it links nothing.
pub(super) const UNAUTHORED: Span = Span::new(0, 0);

/// The tag name of an element authored at `span`: the bytes after its `<`.
#[inline(always)]
pub(super) fn tag_span(span: Span, tag: &str) -> Span {
    let start = span.start + 1;
    Span::new(start, start + len32(tag))
}

/// Where `slice` sits in `source`, when it is a slice of it: the same bytes
/// at the same addresses. Lowered names and values hold such slices until a
/// rewrite copies them into the arena, which is not one.
#[inline]
pub(super) fn authored_span(source: &str, slice: &str) -> Option<Span> {
    let start = (slice.as_ptr() as usize).checked_sub(source.as_ptr() as usize)?;
    let end = start.checked_add(slice.len())?;
    if slice.is_empty() || end > source.len() {
        return None;
    }
    let start = u32::try_from(start).ok()?;
    Some(Span::new(start, start + len32(slice)))
}

/// [`authored_span`] that also places an empty slice (an attribute's `""`
/// value) at the address it was cut at.
#[inline]
fn authored_value_span(source: &str, value: &str) -> Option<Span> {
    if !value.is_empty() {
        return authored_span(source, value);
    }
    let start = (value.as_ptr() as usize).checked_sub(source.as_ptr() as usize)?;
    if start >= source.len() {
        return None;
    }
    let start = u32::try_from(start).ok()?;
    Some(Span::new(start, start))
}

/// The expression inside the interpolation authored at `span`: the bytes
/// between `{{` and `}}` without their padding, as the compatibility parser
/// locates an interpolation's content.
#[inline]
pub(super) fn interpolation_content(source: &str, span: Span) -> Span {
    let Some(text) = source.get(span.start as usize..span.end as usize) else {
        return span;
    };
    let Some(inner) = text.strip_prefix("{{") else {
        return span;
    };
    let inner = inner.strip_suffix("}}").unwrap_or(inner);
    let leading = inner.len() - inner.trim_start().len();
    let start = span.start + 2 + len32(inner.get(..leading).unwrap_or_default());
    Span::new(start, start + len32(inner.trim()))
}

/// The value of the attribute authored at `span`: the bytes between its
/// quotes, or, for a bare same-name bind (`:key`), its argument.
#[inline]
pub(super) fn attribute_value_span(source: &str, span: Span) -> Span {
    let Some(text) = source.get(span.start as usize..span.end as usize) else {
        return span;
    };
    let Some(eq) = text.find('=') else {
        let name = text
            .strip_prefix("v-bind:")
            .or_else(|| text.strip_prefix(':'))
            .unwrap_or(text);
        let start = span.start + len32(text) - len32(name);
        return Span::new(start, span.end);
    };
    let value = text.get(eq + 1..).unwrap_or_default();
    let (skip, inner) = match value.as_bytes().first() {
        Some(quote @ (b'"' | b'\'')) => {
            let inner = value.get(1..).unwrap_or_default();
            let end = inner
                .bytes()
                .position(|byte| byte == *quote)
                .unwrap_or(inner.len());
            (1, inner.get(..end).unwrap_or_default())
        }
        _ => (0, value),
    };
    let start = span.start + len32(text.get(..eq + 1).unwrap_or_default()) + skip;
    Span::new(start, start + len32(inner))
}

/// The tag name of the first element, in document order, authored with
/// exactly `tag`: where a resolved asset is linked, since every use shares
/// one resolution.
#[inline]
pub(super) fn first_tag_span(region: &Region<'_>, source: &str, tag: &str) -> Option<Span> {
    region.ops.iter().find_map(|op| match op {
        Op::Element(element) if element.tag == tag => Some(tag_span(element.span, tag)),
        Op::Element(element) => first_tag_span(&element.children, source, tag),
        Op::Component(component) => {
            let authored = tag_span(component.span, tag);
            if source.get(authored.start as usize..authored.end as usize) == Some(tag)
                && source
                    .as_bytes()
                    .get(authored.end as usize)
                    .is_some_and(|next| {
                        !next.is_ascii_alphanumeric() && !matches!(next, b'-' | b'_' | b'.' | b':')
                    })
            {
                Some(authored)
            } else {
                first_tag_span(&component.children, source, tag)
            }
        }
        Op::If(if_op) => if_op
            .branches
            .iter()
            .find_map(|branch| first_tag_span(&branch.region, source, tag)),
        Op::For(for_op) => first_tag_span(&for_op.region, source, tag),
        Op::OriginalFor(for_op) => first_tag_span(&for_op.region, source, tag),
        Op::Slot(slot) => first_tag_span(&slot.fallback, source, tag),
        Op::And(and) => first_tag_span(&and.region, source, tag),
        Op::Text(_) | Op::Interpolation(_) | Op::ChildValue(_) | Op::Comment(_) => None,
    })
}

#[inline(always)]
fn len32(text: &str) -> u32 {
    u32::try_from(text.len()).unwrap_or(u32::MAX)
}

impl<L: DomLinks> EmitCx<'_, L> {
    /// Push an expression's emitted `text`, authored at `span`.
    #[inline(always)]
    pub(super) fn push_expr(&mut self, text: &str, span: Span) {
        let source = self.source;
        self.buf.push_expression(text, span, source);
    }

    /// [`Self::push_expr`] from a handed-down range.
    #[inline(always)]
    pub(super) fn push_expr_at(&mut self, text: &str, at: L::At) {
        match L::span(at) {
            Some(span) => self.push_expr(text, span),
            None => self.buf.push(text),
        }
    }

    /// Push an expression emitted as `leading`, `text` and `trailing`, where
    /// `text` is authored at `span` and the padding around it is authored too:
    /// the compatibility codegen links the padded value as one expression.
    #[inline(always)]
    pub(super) fn push_padded_expr(
        &mut self,
        leading: &str,
        text: &str,
        trailing: &str,
        span: Span,
    ) {
        if L::RECORDING {
            self.record_padded_expr(leading, text, trailing, span);
            return;
        }
        self.buf.push(leading);
        self.buf.push(text);
        self.buf.push(trailing);
    }

    #[cold]
    #[inline(never)]
    fn record_padded_expr(&mut self, leading: &str, text: &str, trailing: &str, span: Span) {
        let mut padded =
            vize_l0::String::with_capacity(leading.len() + text.len() + trailing.len());
        padded.push_str(leading);
        padded.push_str(text);
        padded.push_str(trailing);
        let span = if span.start < span.end {
            Span::new(
                span.start.saturating_sub(len32(leading)),
                span.end.saturating_add(len32(trailing)),
            )
        } else {
            span
        };
        self.push_expr(padded.as_str(), span);
    }

    /// Push `key` as an object key, generated from the authored name `name`
    /// (a slice of the template, or no link when it is not one).
    #[inline(always)]
    pub(super) fn push_named_key(&mut self, key: &str, name: &str) {
        if L::RECORDING {
            self.record_named_key(key, name);
        } else {
            super::js::push_ident_key(self, key);
        }
    }

    #[cold]
    #[inline(never)]
    fn record_named_key(&mut self, key: &str, name: &str) {
        let Some(span) = authored_span(self.source, name) else {
            super::js::push_ident_key(self, key);
            return;
        };
        self.record_named_key_at(key, span, name);
    }

    /// Push `key` as an object key generated from the authored range `span`,
    /// spelling the symbol `name`.
    #[inline(always)]
    pub(super) fn push_named_key_at(&mut self, key: &str, span: Span, name: &str) {
        if L::RECORDING {
            self.record_named_key_at(key, span, name);
        } else {
            super::js::push_ident_key(self, key);
        }
    }

    #[cold]
    #[inline(never)]
    fn record_named_key_at(&mut self, key: &str, span: Span, name: &str) {
        match key_spelling(key) {
            KeySpelling::Bare => self.buf.push_named(key, span, name),
            KeySpelling::Quoted => {
                self.buf.push("\"");
                self.buf.push_named(key, span, name);
                self.buf.push("\"");
            }
            KeySpelling::Escaped => {
                let at = self.buf.code.len();
                super::js::push_ident_key(self, key);
                let end = self.buf.code.len();
                self.link_written(at + 1, end.saturating_sub(1), span, Some(name));
            }
        }
    }

    /// Link generated bytes `start..end`, already written, to `authored`.
    #[cold]
    #[inline(never)]
    pub(super) fn link_written(
        &mut self,
        start: usize,
        end: usize,
        authored: Span,
        name: Option<&str>,
    ) {
        let generated = Span::new(
            u32::try_from(start).unwrap_or(u32::MAX),
            u32::try_from(end).unwrap_or(u32::MAX),
        );
        self.buf.link_at(generated, authored, name);
    }
}

impl<L: DomLinks> EmitCx<'_, L> {
    /// Push a static attribute's value contents (between quotes the caller
    /// writes), generated from the authored value.
    #[inline(always)]
    pub(super) fn push_attr_value(&mut self, value: &str) {
        let escaped = super::js::escape_js_string(value);
        if L::RECORDING
            && let Some(span) = authored_value_span(self.source, value)
        {
            self.buf.push_linked(escaped.as_str(), span);
        } else {
            self.buf.push(escaped.as_str());
        }
    }

    /// Link a static attribute pair the hoist writer spelled at generated
    /// byte `at`: its key to the authored name, its value to the authored
    /// value.
    #[cold]
    #[inline(never)]
    pub(super) fn link_attr_pair(
        &mut self,
        at: usize,
        pair: &str,
        name: &str,
        value: Option<&str>,
    ) {
        let key_start = match key_spelling(name) {
            KeySpelling::Bare => Some(at),
            KeySpelling::Quoted => Some(at + 1),
            KeySpelling::Escaped => None,
        };
        if let (Some(start), Some(span)) = (key_start, authored_span(self.source, name)) {
            self.link_written(start, start + name.len(), span, Some(name));
        }
        if let Some(value) = value
            && let Some(span) = authored_value_span(self.source, value)
        {
            let escaped = super::js::escape_js_string(value);
            let end = at + pair.len() - 1;
            self.link_written(end - escaped.len(), end, span, None);
        }
    }
}

impl<L: DomLinks> EmitCx<'_, L> {
    /// Push the emitted `text` of an expression the compatibility codegen
    /// held as a node: authored as `source` at `span`, inside the quoted
    /// value whose whole padded contents the node's location covers.
    #[inline(always)]
    pub(super) fn push_node_expr(&mut self, text: &str, source: &str, span: Span) {
        if L::RECORDING {
            let span = self.node_span(source, span);
            self.push_expr(text, span);
        } else {
            self.buf.push(text);
        }
    }

    /// The authored range of the node holding `source` at `span`: the quoted
    /// value around it, padding included, or `span` itself outside quotes.
    #[cold]
    #[inline(never)]
    pub(super) fn node_span(&self, source: &str, span: Span) -> Span {
        let content = super::prefix::node_content(self.source, source, span);
        let text = content.text.as_str();
        if let Some(authored) = authored_span(self.source, text) {
            return authored;
        }
        match content.offset {
            Some(leading) => Span::new(
                span.start
                    .saturating_sub(u32::try_from(leading).unwrap_or(0)),
                span.end
                    .saturating_add(len32(text.get(text.trim_end().len()..).unwrap_or_default())),
            ),
            None => span,
        }
    }
}

impl<L: DomLinks> EmitCx<'_, L> {
    /// Push a string whose authored range was noted where it was made
    /// ([`super::buf::Buf::note`]); unnoted, it links nothing.
    #[inline(always)]
    pub(super) fn push_noted(&mut self, text: &str) {
        if L::RECORDING
            && let Some(span) = self.buf.noted(text)
        {
            self.push_expr(text, span);
        } else {
            self.buf.push(text);
        }
    }
}

impl<L: DomLinks> EmitCx<'_, L> {
    /// Link a static element tree the cache writer serialized at generated
    /// byte `at`: its tags, static attributes and texts, found in the order
    /// the writer spells them.
    #[cold]
    #[inline(never)]
    pub(super) fn link_static_tree(&mut self, at: usize, element: &vize_l2::op::ElementOp<'_>) {
        let mut cursor = at;
        self.link_static_element(&mut cursor, element);
    }

    fn link_static_element(&mut self, cursor: &mut usize, element: &vize_l2::op::ElementOp<'_>) {
        let mut quoted = vize_l0::String::from("\"");
        quoted.push_str(element.tag);
        quoted.push('"');
        if let Some(start) = self.find_written(cursor, quoted.as_str()) {
            self.link_written(
                start + 1,
                start + 1 + element.tag.len(),
                tag_span(element.span, element.tag),
                None,
            );
        }
        for attr in super::hoist::unique_attrs(element.attributes.iter()) {
            self.link_static_attr(cursor, attr);
        }
        for op in element.children.ops.iter() {
            match op {
                Op::Element(child) => self.link_static_element(cursor, child),
                Op::Text(text) => {
                    let escaped = super::js::escape_js_string(text.content);
                    if escaped.is_empty() {
                        continue;
                    }
                    if let Some(start) = self.find_written(cursor, escaped.as_str()) {
                        self.link_written(start, start + escaped.len(), text.span, None);
                    }
                }
                _ => {}
            }
        }
    }

    fn link_static_attr(&mut self, cursor: &mut usize, attr: &vize_l2::op::Attribute<'_>) {
        let mut pair = vize_l0::String::default();
        super::hoist::push_attr_pair(&mut pair, attr);
        let Some(at) = self.find_written(cursor, pair.as_str()) else {
            return;
        };
        self.link_attr_pair(at, pair.as_str(), attr.name, attr.value);
    }

    /// Where `token` is next written at or after `cursor`, moving the cursor
    /// past it.
    fn find_written(&self, cursor: &mut usize, token: &str) -> Option<usize> {
        let found = *cursor + self.buf.code.as_str().get(*cursor..)?.find(token)?;
        *cursor = found + token.len();
        Some(found)
    }
}
