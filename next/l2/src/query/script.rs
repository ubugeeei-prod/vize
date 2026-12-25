//! Public compatibility paths for the original script syntax owned by L1.
pub use vize_ir_l1::embed::authored_program::declarations::{
    DeclarationExport, DeclarationStatement, DeclarationSyntaxError, ScriptDeclaration,
    ScriptDeclarationKind, ScriptDeclarations,
};

#[cfg(test)]
mod tests;

#[cfg(feature = "literal-assignments")]
pub mod assignments;
