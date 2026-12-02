//! Borrowed source coordinates for a context-preserving script projection.
//!
//! These records carry no parser, checking-policy or inferred-type authority.
//! A frontend retains its original Program beside them. In particular an
//! unannotated declaration does not authorize widening its initializer's type.

use vize_l0::{SourceBlock, Span};

/// The complete authored root and the exact script slice inside that root.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ScriptContextSource<'a> {
    pub block: SourceBlock<'a>,
}

/// One direct syntactic value-name occurrence in the original script.
///
/// Imports still require project resolution. Repeated declarations remain
/// separate occurrences. Neither a type nor a template-exposure policy is
/// inferred from this name or from the absence of a TypeScript annotation.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ScriptContextBinding<'a> {
    pub name: &'a str,
    /// File-absolute bytes of the authored identifier, including escapes.
    pub span: Span,
}
