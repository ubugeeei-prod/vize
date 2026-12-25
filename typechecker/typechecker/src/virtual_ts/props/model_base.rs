//! The authored `defineProps` type as the left operand of the intersection that
//! adds the `defineModel` members.

use oxc_allocator::Allocator;
use oxc_ast::ast::{Expression, Statement, TSType};
use oxc_parser::Parser;
use oxc_span::SourceType;
use vize_carton::cstr;

use super::template_model::is_plain_inline_type_literal;

/// Append `type_text & `, parenthesized when `&` would otherwise bind only its
/// last operand: `A | B` becomes `(A | B) & `, so that every arm gets the model
/// members. Any other type is emitted as authored.
pub(super) fn append_model_base(ts: &mut crate::virtual_ts::TextBuf, type_text: &str) {
    if binds_looser_than_intersection(type_text) {
        ts.push_str("(");
        ts.push_str(type_text);
        ts.push_str(") & ");
    } else {
        ts.push_str(type_text);
        ts.push_str(" & ");
    }
}

/// Union, conditional, function and constructor types. The text tests avoid
/// parsing a type that cannot be one; the AST decides.
fn binds_looser_than_intersection(type_text: &str) -> bool {
    if !type_text.contains(['|', '?']) && !type_text.contains("=>") {
        return false;
    }
    // Without strings and comments a balanced literal is exactly one operand.
    if !type_text.contains(['\'', '"', '`', '/']) && is_plain_inline_type_literal(type_text) {
        return false;
    }
    authored_type_is(type_text, |ty| {
        matches!(
            ty,
            TSType::TSUnionType(_)
                | TSType::TSConditionalType(_)
                | TSType::TSFunctionType(_)
                | TSType::TSConstructorType(_)
        )
    })
}

/// Whether `type_text` parses as one type that satisfies `predicate`.
pub(super) fn authored_type_is(
    type_text: &str,
    predicate: impl FnOnce(&TSType<'_>) -> bool,
) -> bool {
    let source = cstr!("null as {type_text};");
    let allocator = Allocator::default();
    let parsed = Parser::new(&allocator, source.as_str(), SourceType::ts()).parse();
    if parsed.panicked || !parsed.diagnostics.is_empty() {
        return false;
    }
    let [Statement::ExpressionStatement(statement)] = parsed.program.body.as_slice() else {
        return false;
    };
    let Expression::TSAsExpression(assertion) = &statement.expression else {
        return false;
    };
    predicate(&assertion.type_annotation)
}

#[cfg(test)]
mod tests {
    use super::append_model_base;

    fn base(type_text: &str) -> vize_carton::String {
        let mut ts = crate::virtual_ts::TextBuf::default();
        append_model_base(&mut ts, type_text);
        vize_carton::String::from(ts.as_str())
    }

    #[test]
    fn looser_types_are_parenthesized() {
        for (authored, expected) in [
            ("A | B", "(A | B) & "),
            ("A & B | C & D", "(A & B | C & D) & "),
            (
                "\n  | { a: 'x' }\n  | B\n",
                "(\n  | { a: 'x' }\n  | B\n) & ",
            ),
            ("A | B // last\n", "(A | B // last\n) & "),
            ("{ a: '{' } | { b: '}' }", "({ a: '{' } | { b: '}' }) & "),
            ("T extends string ? A : B", "(T extends string ? A : B) & "),
            (
                "T extends (infer U extends string)[] ? U : never",
                "(T extends (infer U extends string)[] ? U : never) & ",
            ),
            ("() => void", "(() => void) & "),
            ("abstract new () => A", "(abstract new () => A) & "),
        ] {
            assert_eq!(base(authored), expected);
        }
    }

    #[test]
    fn other_types_keep_the_authored_bytes() {
        for authored in [
            "Props",
            "Props<A | B>",
            "{ a?: string | number }",
            "{ a?: 'x' | 'y'; b: () => void }",
            "{ a: '}' | 'b' }",
            "(A | B)",
            "A & { b?: string }",
            "A & (B | C)",
            "keyof A & { b?: string }",
            "Map['a' | 'b']",
            "typeof import('./a?raw')",
            "{ [K in 'a' | 'b']?: string }",
            "A |",
        ] {
            let mut expected = vize_carton::String::from(authored);
            expected.push_str(" & ");
            assert_eq!(base(authored), expected);
        }
    }
}
