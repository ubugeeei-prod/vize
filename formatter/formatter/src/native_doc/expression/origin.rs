//! Private borrowed authority; neither AST references nor source tuples mint it.

use oxc_ast::ast::Expression;
use vize_ir_l1::embed::{
    EmbedSource, SourceError,
    syntax::{CommentView, ExpressionView, RetainedExpression},
};
use vize_shared_lib::Span;

use super::ExpressionRefusal;

#[derive(Clone, Copy)]
pub(super) enum Origin<'p, 'a> {
    Retained(&'p RetainedExpression<'a>),
    Borrowed(&'p ExpressionView<'p, 'a>),
}

impl<'p, 'a> Origin<'p, 'a> {
    pub fn source(self) -> EmbedSource<'a> {
        match self {
            Self::Retained(original) => original.source(),
            Self::Borrowed(original) => original.source(),
        }
    }

    pub fn expression(self) -> Result<&'p Expression<'a>, ExpressionRefusal> {
        let (root, content) = match self {
            Self::Retained(original) => {
                let admitted =
                    original
                        .admitted_expression()
                        .ok_or(ExpressionRefusal::Unadmitted {
                            hole: original.hole(),
                        })?;
                (admitted.expression(), admitted.content())
            }
            Self::Borrowed(original) => {
                let admitted = original.admitted_expression();
                (admitted.expression(), admitted.content())
            }
        };
        if !core::ptr::eq(content, self.source().text()) {
            return Err(ExpressionRefusal::SourceMismatch {
                span: self.source().span(),
            });
        }
        Ok(root)
    }

    pub fn decoded_span(self, span: oxc_span::Span) -> Result<Span, SourceError> {
        match self {
            Self::Retained(original) => original.decoded_span(span),
            Self::Borrowed(original) => original.decoded_span(span),
        }
    }

    pub fn comments(
        self,
        mut visit: impl FnMut(CommentView<'p, 'a>) -> Result<(), ExpressionRefusal>,
    ) -> Result<(), ExpressionRefusal> {
        match self {
            Self::Retained(original) => {
                for comment in original.comments() {
                    visit(comment)?;
                }
            }
            Self::Borrowed(original) => {
                for comment in original.comments() {
                    visit(comment)?;
                }
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    //! Genuine private borrowed-source controls; no historical comment admission.

    use super::super::{ExpressionRefusal, borrowed_document, source::Context};
    use super::Origin;
    use crate::native_doc::{PrintOptions, expression_document, print};
    use vize_ir_l1::embed::syntax::parse_once;
    use vize_ir_l1::embed::{Embed, Grammar, Lang, Shape, SourceError, prepare_attribute_value};
    use vize_ir_l1::framework::vue::version::v2::surface;
    use vize_shared_lib::{Allocator, SourceRoot, Span};

    #[test]
    fn genuine_private_borrowed_comments_and_entity_projection_keep_stock_authority() {
        let arena = Allocator::default();
        for text in ["a/*keep*/+b", "&fjlig;"] {
            let source =
                prepare_attribute_value(&arena, text, Span::new(0, text.len() as u32)).unwrap();
            let owner = parse_once(
                &arena,
                Embed {
                    source,
                    grammar: Grammar {
                        shape: Shape::Expr,
                        lang: Lang::Js,
                    },
                },
            );
            let view = owner.borrow_expression().unwrap();
            let root = view.expression() as *const _;
            let before: std::vec::Vec<_> = view
                .comments()
                .map(|c| (c.decoded_span().unwrap(), c.text().unwrap().as_ptr()))
                .collect();
            let block = SourceRoot::new(text).unwrap().whole_block();
            let document = borrowed_document(&view, block, &arena).unwrap();
            assert_eq!(
                print(&document, &PrintOptions::default()),
                if text == "&fjlig;" {
                    "&fjlig;"
                } else {
                    "a/*keep*/+ b"
                }
            );
            assert_eq!(view.expression() as *const _, root);
            assert_eq!(
                view.comments()
                    .map(|c| (c.decoded_span().unwrap(), c.text().unwrap().as_ptr()))
                    .collect::<std::vec::Vec<_>>(),
                before
            );
            let context = Context::from_origin(Origin::Borrowed(&view), block, &arena).unwrap();
            if text == "&fjlig;" {
                assert_eq!(
                    context.authored_span(Span::new(0, 1)),
                    Err(ExpressionRefusal::Projection {
                        offset: 0,
                        error: SourceError::PartialEntityBoundary
                    })
                );
                assert_eq!(context.authored_span(Span::new(0, 2)), Ok(Span::new(0, 7)));
            }
            let copied = text.to_owned();
            assert!(matches!(
                borrowed_document(
                    &view,
                    SourceRoot::new(&copied).unwrap().whole_block(),
                    &arena
                ),
                Err(ExpressionRefusal::SourceMismatch { .. })
            ));
        }
        // The real once-decoded parent proves this identity piece; it intentionally
        // has no resident map and still borrows the original decoded arena buffer.
        let text = "前x&amp;尾";
        let prepared =
            prepare_attribute_value(&arena, text, Span::new(0, text.len() as u32)).unwrap();
        let source = prepared.slice_in(&arena, Span::new(3, 4)).unwrap();
        assert!(prepared.decode_map().is_some());
        assert!(source.decode_map().is_none());
        assert_eq!(source.span(), Span::new(3, 4));
        assert_eq!(source.text(), "x");
        assert_ne!(source.text().as_ptr(), text[3..4].as_ptr());
        assert_eq!(source.authored_span(Span::new(0, 1)), Ok(Span::new(3, 4)));
        let owner = parse_once(
            &arena,
            Embed {
                source,
                grammar: Grammar {
                    shape: Shape::Expr,
                    lang: Lang::Js,
                },
            },
        );
        let block = SourceRoot::new(text).unwrap().whole_block();
        {
            let view = owner.borrow_expression().unwrap();
            let root = view.expression() as *const _;
            let document = borrowed_document(&view, block, &arena).unwrap();
            assert_eq!(print(&document, &PrintOptions::default()), "x");
            assert_eq!(view.expression() as *const _, root);
            let copied = text.to_owned();
            assert!(matches!(
                borrowed_document(
                    &view,
                    SourceRoot::new(&copied).unwrap().whole_block(),
                    &arena
                ),
                Err(ExpressionRefusal::SourceMismatch {
                    span: Span { start: 3, end: 4 }
                })
            ));
        }
        // Existing public retained-expression admission remains byte-for-byte the
        // same policy; consuming the genuine original is used only by this law.
        let retained = owner.into_expression().unwrap();
        assert!(matches!(
            expression_document(&retained, block, &arena),
            Err(ExpressionRefusal::SourceMismatch {
                span: Span { start: 3, end: 4 }
            })
        ));
        // Native Vue2 does not grant the stock comment case a TextView.
        let owner = surface::parse_component(&arena, "{{ a/*keep*/+b }}").unwrap();
        assert_eq!(
            owner
                .text_for(owner.children().next().unwrap())
                .unwrap_err(),
            surface::TextRefusal::Boundary(
                vize_ir_l1::framework::vue::version::v2::text::TextBoundaryKind::CommentSyntax
            )
        );
    }
}
