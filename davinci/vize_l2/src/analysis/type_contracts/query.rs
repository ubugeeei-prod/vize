//! Pure queries over neutral type facts. This module never parses source.
mod events;
mod props;
use super::{TypeDeclarationSyntaxKind, TypeExpression};
use crate::analysis::type_world::{TypeDeclarationId, TypeLookup};
pub use events::{ScopedTypeEvents, resolve_declaration_events, resolve_events};
pub use props::{
    ScopedTypeProperties, ScopedTypeProperty, resolve_declaration_properties, resolve_properties,
};
use vize_l0::{CompactString, Span};

/// A text frame supplied alongside neutral facts, not parsing authority.
#[derive(Debug, Clone, Copy)]
pub struct ContractText<'a> {
    pub source: &'a str,
    pub start: u32,
}
impl ContractText<'_> {
    pub fn text(&self, span: Span) -> Option<&str> {
        let start = span.start.checked_sub(self.start)?;
        let end = span.end.checked_sub(self.start)?;
        self.source.get(start as usize..end as usize)
    }
}
#[derive(Debug, Clone, Copy)]
pub struct TypeContractInput<'a> {
    pub expression: &'a TypeExpression,
    pub text: ContractText<'a>,
}
pub struct TypeDeclarationContract<'a> {
    pub kind: TypeDeclarationSyntaxKind,
    pub body: TypeContractInput<'a>,
    pub extends: &'a [TypeExpression],
    pub binders: &'a [CompactString],
}

/// A borrowed semantic view. Implementing it grants no original-source or
/// completeness receipt; native callers retain their opaque owner separately.
pub trait TypeContractWorld {
    fn resolve(&self, module: &str, name: &str) -> TypeLookup;
    fn resolve_import(&self, module: &str, specifier: &str, name: &str) -> TypeLookup;
    fn declaration(&self, id: &TypeDeclarationId) -> Option<TypeDeclarationContract<'_>>;
}
