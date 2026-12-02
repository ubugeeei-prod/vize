//! Direct declaration queries over the original L1 script syntax.
//!
//! Syntax traversal belongs to the grammar frontend. These exports preserve
//! the established query surface while native lowering can observe the same
//! declaration and statement walk below L2.
pub use vize_l1::embed::authored_program::declarations::{
    DeclarationExport, DeclarationStatement, DeclarationSyntaxError, ScriptDeclaration,
    ScriptDeclarationKind, ScriptDeclarations,
};

#[cfg(test)]
mod tests;

#[cfg(feature = "literal-assignments")]
pub mod assignments;
