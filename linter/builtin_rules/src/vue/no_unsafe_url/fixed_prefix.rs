//! Links whose fixed start already decides the protocol.

use oxc_allocator::Allocator;
use oxc_ast::ast::{BinaryOperator, Expression};
use oxc_parser::Parser;
use oxc_span::{GetSpan, SourceType};
use vize_shared_lib::String;

/// Protocols that navigate or open an application, and never run script.
const LINK_PROTOCOLS: [&str; 5] = ["http", "https", "mailto", "sms", "tel"];

/// The text `source` always starts with: a string, a template or a `+` chain.
pub(super) fn fixed_prefix(source: &str) -> Option<String> {
    if !source.contains(['\'', '"', '`']) {
        return None;
    }
    let allocator = Allocator::default();
    let source_type = SourceType::default().with_typescript(true);
    let parsed = Parser::new(&allocator, source, source_type)
        .parse_expression()
        .ok()?;
    let rest = source.get(parsed.span().end as usize..)?;
    if !rest.trim().is_empty() {
        return None;
    }
    leading_text(&parsed).map(String::from)
}

fn leading_text<'a>(expression: &Expression<'a>) -> Option<&'a str> {
    match expression.get_inner_expression() {
        Expression::StringLiteral(literal) => Some(literal.value.as_str()),
        Expression::TemplateLiteral(template) => {
            Some(template.quasis.first()?.value.cooked?.as_str())
        }
        Expression::BinaryExpression(binary) if binary.operator == BinaryOperator::Addition => {
            leading_text(&binary.left)
        }
        _ => None,
    }
}

/// Whether no text after `prefix` can turn the link into `javascript:`.
///
/// Either the prefix names a link protocol, or it reaches a `/`, `?` or `#`
/// before any `:`, which makes the whole link relative.
pub(super) fn settles_protocol(prefix: &str) -> bool {
    let Some(end) = prefix.find([':', '/', '?', '#']) else {
        return false;
    };
    let (head, rest) = prefix.split_at(end);
    // An undecoded character reference may still spell a protocol.
    if head.contains('&') {
        return false;
    }
    !rest.starts_with(':')
        || LINK_PROTOCOLS
            .iter()
            .any(|protocol| head.eq_ignore_ascii_case(protocol))
}

#[cfg(test)]
mod tests {
    use super::{fixed_prefix, settles_protocol};

    #[test]
    fn reads_the_start_of_strings_templates_and_concatenations() {
        for (source, expected) in [
            ("'/a'", Some("/a")),
            ("`/a/${id}`", Some("/a/")),
            ("'/a/' + id + '/b'", Some("/a/")),
            ("('/a/' + id) as string", Some("/a/")),
            ("`${base}/a`", Some("")),
            ("base + '/a'", None),
            ("'/a' + id ? other : url", None),
            ("'/a' && url", None),
            ("`/a` ? url : `/b`", None),
            ("url", None),
        ] {
            assert_eq!(fixed_prefix(source).as_deref(), expected, "{source}");
        }
    }

    #[test]
    fn only_a_link_protocol_or_a_relative_start_settles_the_protocol() {
        for prefix in [
            "/", "//", "./a", "a/", "?q=", "#", "tel:", "MAILTO:", "https://",
        ] {
            assert!(settles_protocol(prefix), "{prefix}");
        }
        for prefix in [
            "",
            "java",
            "javascript:",
            " javascript:",
            "java\nscript:",
            "vbscript:",
            "data:",
            "blob:",
            "&#106;avascript:",
            ":",
        ] {
            assert!(!settles_protocol(prefix), "{prefix}");
        }
    }
}
