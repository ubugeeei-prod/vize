//! Links whose fixed start already decides the protocol.

use oxc_ast::ast::{BinaryOperator, Expression};

/// Protocols that navigate or open an application, and never run script.
const LINK_PROTOCOLS: [&str; 5] = ["http", "https", "mailto", "sms", "tel"];

/// The text `expression` always starts with: a string, a template or a `+` chain.
pub(super) fn fixed_prefix<'a>(expression: &Expression<'a>) -> Option<&'a str> {
    match expression.get_inner_expression() {
        Expression::StringLiteral(literal) => Some(literal.value.as_str()),
        Expression::TemplateLiteral(template) => {
            Some(template.quasis.first()?.value.cooked?.as_str())
        }
        Expression::BinaryExpression(binary) if binary.operator == BinaryOperator::Addition => {
            fixed_prefix(&binary.left)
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
    use super::settles_protocol;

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
