//! Recorded links for cached static vnode trees.

use super::{DomLinks, EmitCx, authored_span, tag_span};
use vize_ir_l2::op::Op;
use vize_shared_lib::general::quoted_name::{KeySpelling, key_spelling};

impl<L: DomLinks> EmitCx<'_, L> {
    /// Link a static element tree the cache writer serialized at generated
    /// byte `at`: its tags, static props and texts, found in the order
    /// the writer spells them.
    #[cold]
    #[inline(never)]
    pub(in crate::targets::dom::artifact) fn link_static_tree(
        &mut self,
        at: usize,
        element: &vize_ir_l2::op::ElementOp<'_>,
    ) {
        let mut cursor = at;
        self.link_static_element(&mut cursor, element);
    }

    fn link_static_element(&mut self, cursor: &mut usize, element: &vize_ir_l2::op::ElementOp<'_>) {
        let mut quoted = vize_shared_lib::String::from("\"");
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
        self.link_static_props(cursor, element);
        if element.children.ops.len() > 1
            && element
                .children
                .ops
                .iter()
                .all(|op| matches!(op, Op::Text(_)))
        {
            self.link_cached_text_run(cursor, element);
            return;
        }
        for op in element.children.ops.iter() {
            match op {
                Op::Element(child) => {
                    vize_shared_lib::ensure_sufficient_stack(|| {
                        self.link_static_element(cursor, child)
                    });
                }
                Op::Text(text) => {
                    let escaped = super::super::js::escape_js_string(text.content);
                    if escaped.is_empty() {
                        continue;
                    }
                    let quoted = vize_shared_lib::cstr!("\"{escaped}\"");
                    if let Some(start) = self.find_written(cursor, quoted.as_str()) {
                        self.link_written(start + 1, start + 1 + escaped.len(), text.span, None);
                    }
                }
                _ => {}
            }
        }
    }

    fn link_cached_text_run(
        &mut self,
        cursor: &mut usize,
        element: &vize_ir_l2::op::ElementOp<'_>,
    ) {
        // The cached writer concatenates all-text children into one token.
        // Foreign CDATA can leave several L2 texts here, while the legacy
        // parser merges them into one text with one encompassing source span.
        let mut escaped = vize_shared_lib::String::default();
        let mut span: Option<vize_shared_lib::Span> = None;
        for op in element.children.ops.iter() {
            let Op::Text(text) = op else {
                return;
            };
            if text.content.is_empty() {
                continue;
            }
            escaped.push_str(super::super::js::escape_js_string(text.content).as_str());
            span = Some(vize_shared_lib::Span::new(
                span.map_or(text.span.start, |span| span.start),
                text.span.end,
            ));
        }
        let Some(span) = span else { return };
        let quoted = vize_shared_lib::cstr!("\"{escaped}\"");
        if let Some(start) = self.find_written(cursor, quoted.as_str()) {
            self.link_written(start + 1, start + 1 + escaped.len(), span, None);
        }
    }

    fn link_static_props(&mut self, cursor: &mut usize, element: &vize_ir_l2::op::ElementOp<'_>) {
        use super::super::props::{Piece, pieces};
        let Ok(pieces) = pieces(&element.attributes, &element.bindings, false) else {
            return;
        };
        for (index, piece) in pieces.iter().enumerate() {
            let Some((key, pair)) =
                super::super::props_static::recorded_static_prop(&pieces, index, self.is_ts)
            else {
                continue;
            };
            let Some(at) = self.find_written(cursor, pair.as_str()) else {
                continue;
            };
            match piece {
                Piece::Attr(attr) => self.link_attr_pair(at, pair.as_str(), attr.name, attr.value),
                Piece::Bind(bind) => self.link_cached_bind(at, key.as_str(), pair.as_str(), bind),
                _ => {}
            }
        }
    }

    fn link_cached_bind(
        &mut self,
        at: usize,
        key: &str,
        pair: &str,
        bind: &vize_ir_l2::op::BindOp<'_>,
    ) {
        use vize_ir_l2::op::DynamicName;
        if let Some(DynamicName::Static(name)) = bind.name {
            let start = match key_spelling(key) {
                KeySpelling::Bare => Some(at),
                KeySpelling::Quoted => Some(at + 1),
                KeySpelling::Escaped => None,
            };
            if let (Some(start), Some(span)) = (start, authored_span(self.source, name)) {
                self.link_written(start, start + key.len(), span, Some(name));
            }
        }
        let Ok(value) = super::super::props::bind_value(bind) else {
            return;
        };
        let Some(js) = value.js() else {
            return;
        };
        let text = super::super::props::bind_value_text(js, self.is_ts);
        let start = at + pair.len() - text.len();
        self.buf
            .link_expression_at(start, text.as_str(), js.span, self.source);
    }

    /// Where `token` is next written at or after `cursor`, moving the cursor
    /// past it.
    fn find_written(&self, cursor: &mut usize, token: &str) -> Option<usize> {
        let found = *cursor + self.buf.code.as_str().get(*cursor..)?.find(token)?;
        *cursor = found + token.len();
        Some(found)
    }
}
