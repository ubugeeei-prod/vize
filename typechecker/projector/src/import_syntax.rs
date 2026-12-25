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
