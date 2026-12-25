//! Vue compiler errors for template values TypeScript never sees.
//!
//! The projection repairs an unfinished value (`{{ count + }}` reads `count`),
//! so the type checker keeps checking every other file. The compiler rejects
//! it; these diagnostics report it once, as `@vue/compiler-sfc` does, at the
//! authored value.

use std::path::Path;

use oxc_allocator::Allocator;
use oxc_parser::Parser;
use oxc_span::SourceType;
use vize_carton::{String, cstr};

use super::diagnostic_for_offset;
use crate::diagnostics::Diagnostic;
use vize_typechecker_generator::SfcBlockType;

/// The template block a diagnostic offset is relative to.
pub(super) struct TemplateText<'a> {
    pub(super) text: &'a str,
    pub(super) offset: u32,
}

/// Append one diagnostic per repaired template-relative `(start, end)` value,
/// in source order. Each value is parsed again only to word the error.
pub(super) fn push_diagnostics(
    path: &Path,
    source: &str,
    template: Option<TemplateText<'_>>,
    repaired: &[(u32, u32)],
    diagnostics: &mut Vec<Diagnostic>,
) {
    let Some(template) = template else {
        return;
    };
    for &(start, end) in repaired {
        let value = template
            .text
            .get(start as usize..end as usize)
            .unwrap_or_default();
        let message = cstr!(
            "Error parsing JavaScript expression: {}",
            parse_error_detail(value.trim())
        );
        diagnostics.push(diagnostic_for_offset(
            path,
            source,
            template.offset + start,
            message,
            SfcBlockType::Template,
        ));
    }
}

/// The parser's first message, as the compiler's invalid-expression error
/// words it.
fn parse_error_detail(value: &str) -> String {
    let allocator = Allocator::default();
    match Parser::new(&allocator, value, SourceType::ts()).parse_expression() {
        Err(errors) => errors.first().map_or_else(
            || String::from("invalid expression"),
            |error| String::from(error.message.as_ref()),
        ),
        Ok(_) => String::from("Unexpected token"),
    }
}

#[cfg(test)]
mod tests {
    use super::parse_error_detail;

    #[test]
    fn details_name_the_parser_error() {
        assert_eq!(parse_error_detail("count +").as_str(), "Unexpected token");
        assert_eq!(parse_error_detail("count.").as_str(), "Unexpected token");
    }
}
