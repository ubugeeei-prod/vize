//! Cold type-grammar qualification for otherwise suspicious assertion pipes.

use crate::script_pass::{NodeRule, Root, ScriptPass, TypeSyntax, Walk};
use oxc_allocator::Allocator;
use oxc_ast::ast::TSUnionType;
use oxc_ast::{AstKind, AstType};
use oxc_parser::Parser;
use oxc_span::{GetSpan, SourceType};
use vize_l0::String;
use vize_l0::expression_guard::expression_is_safe_to_parse;

pub(super) fn extend_union_spans(source: &str, spans: &mut Vec<(usize, usize)>) {
    let has_assertion = source
        .split(|character: char| {
            !(character.is_alphanumeric() || character == '_' || character == '$')
        })
        .any(|word| matches!(word, "as" | "satisfies"));
    if !has_assertion {
        return;
    }
    // Preserve parentheses and force the entire authored expression to finish.
    // The newline permits an authored trailing line comment before the wrapper.
    let mut wrapped = String::with_capacity(source.len() + 3);
    wrapped.push('(');
    wrapped.push_str(source);
    wrapped.push_str("\n)");
    if !expression_is_safe_to_parse(&wrapped) {
        return;
    }
    let allocator = Allocator::default();
    let Ok(expression) = Parser::new(&allocator, &wrapped, SourceType::ts()).parse_expression()
    else {
        return;
    };
    if expression.span().end as usize != wrapped.len() {
        return;
    }
    ScriptPass::visit(UnionSpans { spans }, Root::Expression(&expression));
}

pub(crate) struct UnionSpans<'spans> {
    spans: &'spans mut Vec<(usize, usize)>,
}

impl<'a> UnionSpans<'_> {
    fn on_ts_union_type(&mut self, union: &TSUnionType<'a>) {
        self.spans
            .push((union.span.start as usize - 1, union.span.end as usize - 1));
    }
}

impl<'a> NodeRule<'a> for UnionSpans<'_> {
    const ENTER: &'static [AstType] = &[AstType::TSUnionType];
    const TYPES: TypeSyntax = TypeSyntax::All;

    fn enter(
        &mut self,
        kind: AstKind<'a>,
        _result: &mut crate::rules::script::ScriptLintResult,
    ) -> Walk {
        if let AstKind::TSUnionType(it) = kind {
            self.on_ts_union_type(it);
        }
        Walk::Children
    }
}
