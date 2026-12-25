//! The syntax of module specifiers: where a module names another, and what an
//! edited text keeps of a parse. Which file a specifier reaches is not known here.

pub mod collect;
pub mod empty_vue_stars;
mod jsdoc;
mod module_literals;
mod rewrite_syntax;
mod specifier_span;

pub use jsdoc::import_tag_literal;
pub use module_literals::ModuleLiterals;
pub use rewrite_syntax::{
    ModuleRewriteSyntax, ParsedRewriteSyntax, ReplacedLiterals, RewriteSyntaxMode, SyntaxRewrite,
    parse_rewrite_syntax,
};
pub use specifier_span::{ModuleSpecifierSpan, ModuleSpecifierSpans};
use vize_typechecker_generator::import_source_map::{ImportSourceMap, RewriteResult};

/// Suffix of an unresolved aliased `.vue.ts` import, so TypeScript cannot resolve
/// the generated mirror by accident.
pub const AUTHORED_VUE_TS_ALIAS_SENTINEL: &str = ".__vize_authored_vue_ts_alias__";

/// Whether `source` holds a quoted specifier that starts with `./` or `../`.
pub fn source_may_contain_relative_specifier(source: &str) -> bool {
    let bytes = source.as_bytes();
    let mut cursor = 0;
    while let Some(next) = memchr::memchr2(b'\'', b'"', bytes.get(cursor..).unwrap_or_default()) {
        let quote_at = cursor + next;
        let Some(&quote) = bytes.get(quote_at) else {
            break;
        };
        let rest = bytes.get(quote_at + 1..).unwrap_or_default();
        if rest.starts_with(b"./")
            || rest.starts_with(b"../")
            || rest.starts_with(&[b'.', quote])
            || rest.starts_with(&[b'.', b'.', quote])
        {
            return true;
        }
        cursor = quote_at + 1;
    }
    false
}
