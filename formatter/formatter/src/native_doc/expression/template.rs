//! Source-backed quasis and original substitution children, without retokenizing strings.

use oxc_ast::ast::TemplateLiteral;
use oxc_span::GetSpan;
use vize_shared_lib::{Span, Vec};

use super::{
    Doc, ExpressionRefusal,
    source::{Context, Gap},
};

impl<'a> Context<'_, 'a> {
    pub(super) fn template(
        &mut self,
        template: &TemplateLiteral<'a>,
        span: Span,
        depth: usize,
    ) -> Result<Doc<'a>, ExpressionRefusal> {
        let invalid = || ExpressionRefusal::InvalidFraming { span };
        if template.quasis.len() != template.expressions.len() + 1 {
            return Err(invalid());
        }
        let mut parts = Vec::new_in(&self.allocator);
        let mut cursor = span.start;
        for (index, quasi) in template.quasis.iter().enumerate() {
            let raw = self.decoded_span(quasi.span)?;
            let tail = index == template.expressions.len();
            if quasi.tail != tail
                || raw.start < cursor
                || raw.start > raw.end
                || raw.end >= span.end
            {
                return Err(invalid());
            }
            // OXC's quasi spans exclude the opening backtick/closing brace
            // and the following `${`/backtick. Check those original tokens;
            // never search inside raw text for apparent substitution syntax.
            let open = self.token(
                Span::new(cursor, raw.start),
                if index == 0 { "`" } else { "}" },
            )?;
            if open.end != raw.start || index == 0 && open.start != span.start {
                return Err(invalid());
            }
            parts.push(self.gap(Span::new(cursor, open.start), Gap::Empty)?);
            parts.push(self.text(open)?);
            parts.push(self.text(raw)?);
            if tail {
                let close = self.token(Span::new(raw.end, span.end), "`")?;
                if close.start != raw.end || close.end != span.end {
                    return Err(invalid());
                }
                parts.push(self.text(close)?);
            } else {
                let expression = template.expressions.get(index).ok_or_else(invalid)?;
                let child = self.decoded_span(expression.span())?;
                let next =
                    self.decoded_span(template.quasis.get(index + 1).ok_or_else(invalid)?.span)?;
                if child.start < raw.end || child.start >= child.end || child.end >= next.start {
                    return Err(invalid());
                }
                let open = self.token(Span::new(raw.end, child.start), "${")?;
                if open.start != raw.end {
                    return Err(invalid());
                }
                parts.push(self.text(open)?);
                parts.push(self.gap(Span::new(open.end, child.start), Gap::Empty)?);
                parts.push(self.node(expression, span, depth + 1)?);
                cursor = child.end;
            }
        }
        Ok(Doc::concat(parts))
    }
}
