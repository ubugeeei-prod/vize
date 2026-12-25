use super::{Context, NativeHoleKind};
use crate::native::ConstructionFactory;
use vize_ir_l1::markup::Token;
use vize_ir_l1::markup::entity::{EntityContext, decode_one, needs_decoding};
use vize_shared_lib::String;

impl<'a> Context<'_, 'a> {
    pub(super) fn text<R: ConstructionFactory<'a>>(&mut self, region: &mut R, token: &Token<'a>) {
        let span = self.token_span(token);
        let text = decode_references(self.allocator, token.text, EntityContext::Text);
        let result = region.text(text, span);
        self.produced(region, result, "native.text", span, "ui.text");
    }

    pub(super) fn comment<R: ConstructionFactory<'a>>(
        &mut self,
        region: &mut R,
        token: &Token<'a>,
    ) {
        let span = self.token_span(token);
        let Some(body) = token
            .text
            .strip_prefix("<!--")
            .and_then(|body| body.strip_suffix("-->"))
        else {
            self.hole(region, NativeHoleKind::UnexpectedMarkup, span);
            return;
        };
        let result = region.comment(body, span);
        self.produced(region, result, "native.comment", span, "ui.comment");
    }
}

/// `raw` with its character references decoded in `context`; the authored
/// slice when it holds none.
pub(crate) fn decode_references<'a>(
    allocator: &'a vize_shared_lib::Allocator,
    raw: &'a str,
    context: EntityContext,
) -> &'a str {
    if !needs_decoding(raw.as_bytes()) {
        return raw;
    }
    let mut output = String::default();
    let mut cursor = 0;
    for (at, _) in raw.match_indices('&') {
        if at < cursor {
            continue;
        }
        let Some((value, consumed)) = raw
            .as_bytes()
            .get(at..)
            .and_then(|bytes| decode_one(bytes, context))
        else {
            continue;
        };
        let Some(end) = at.checked_add(consumed) else {
            continue;
        };
        if consumed == 0 || raw.get(at..end).is_none() {
            continue;
        }
        if let Some(literal) = raw.get(cursor..at) {
            output.push_str(literal);
        }
        value.for_each(|scalar| output.push(scalar));
        cursor = end;
    }
    if cursor == 0 {
        return raw;
    }
    if let Some(tail) = raw.get(cursor..) {
        output.push_str(tail);
    }
    allocator.alloc_str(output.as_str())
}

#[cfg(feature = "component-text-condense")]
impl<'a> Context<'_, 'a> {
    pub(super) fn component_text_at<R: ConstructionFactory<'a>>(
        &mut self,
        region: &mut R,
        child: &vize_ir_l1::markup::SurfaceChild<'a>,
        children: &[vize_ir_l1::markup::SurfaceChild<'a>],
        index: Option<usize>,
    ) -> bool {
        let (vize_ir_l1::markup::SurfaceChild::Text(token), Some(lane), Some(index)) =
            (child, self.text_lane, index)
        else {
            return false;
        };
        let previous = index.checked_sub(1).and_then(|i| children.get(i));
        let next = children.get(index + 1);
        let span = self.token_span(token);
        let decoded = decode_references(self.allocator, token.text, EntityContext::Text);
        if let Some(text) = lane.component_text(self.allocator, decoded, span.start, previous, next)
        {
            let result = region.text(text, span);
            self.produced(region, result, "native.text", span, "ui.text");
        } else {
            self.record(region, "condense.drop-whitespace", None, span, "");
        }
        true
    }
}
