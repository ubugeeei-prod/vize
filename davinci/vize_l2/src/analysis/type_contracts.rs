//! Neutral, ordered type syntax facts. Grammar observation belongs below L2.
//!
//! Ranges refer to the original file. Text is held once by the original-owner
//! carrier; nested expressions retain ranges instead of duplicating raw text.
use alloc::{boxed::Box, vec::Vec};
use vize_l0::{CompactString, Span};
mod query;
pub use query::{
    ContractText, ScopedTypeEvents, ScopedTypeProperties, ScopedTypeProperty, TypeContractInput,
    TypeContractWorld, TypeDeclarationContract, resolve_declaration_events,
    resolve_declaration_properties, resolve_events, resolve_properties,
};

#[derive(Debug, PartialEq, Eq)]
pub struct TypeExpression {
    pub span: Span,
    pub kind: TypeExpressionKind,
}

#[derive(Debug, PartialEq, Eq)]
pub enum TypeExpressionKind {
    Members(Vec<TypeMember>),
    Callable(TypeCallable),
    Parenthesized(Box<TypeExpression>),
    Intersection(Vec<TypeExpression>),
    Union(Vec<TypeExpression>),
    Reference {
        name: Span,
        arguments: Option<Vec<TypeExpression>>,
    },
    Import {
        specifier: CompactString,
        qualifier: Option<Span>,
        arguments: Option<Vec<TypeExpression>>,
        /// Retain attributes/options without claiming semantic support.
        options: Option<Span>,
    },
    Literal(TypeLiteral),
    /// The exact unsupported syntax stays observable through `span`.
    Unsupported,
}

#[derive(Debug, PartialEq, Eq)]
pub enum TypeLiteral {
    Text(CompactString),
    Number(CompactString),
    Boolean(bool),
    BigInt(CompactString),
    Unsupported,
}

#[derive(Debug, PartialEq, Eq)]
pub struct TypeMember {
    pub span: Span,
    pub kind: TypeMemberKind,
}

#[derive(Debug, PartialEq, Eq)]
pub enum TypeMemberKind {
    Property {
        /// Property and event catalogs have different authored key policies.
        property_key: Option<CompactString>,
        event_key: Option<CompactString>,
        annotation: Option<Span>,
        optional: bool,
    },
    Method {
        property_key: Option<CompactString>,
        event_key: Option<CompactString>,
        result: Option<Span>,
        optional: bool,
        kind: TypeMethodKind,
    },
    Call(TypeCallable),
    Unsupported,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TypeMethodKind {
    Method,
    Getter,
    Setter,
}

#[derive(Debug, PartialEq, Eq)]
pub struct TypeCallable {
    pub has_this: bool,
    pub first_parameter: Option<TypeParameter>,
}

#[derive(Debug, PartialEq, Eq)]
pub struct TypeParameter {
    pub identifier: bool,
    pub annotation: Option<Box<TypeExpression>>,
}

#[derive(Debug, PartialEq, Eq)]
pub struct TypeDeclarationSyntax {
    pub name: CompactString,
    pub name_span: Span,
    pub span: Span,
    pub kind: TypeDeclarationSyntaxKind,
    pub body: TypeExpression,
    pub extends: Vec<TypeExpression>,
    pub parameters: Option<TypeBinders>,
    pub export: TypeDeclarationExport,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TypeDeclarationSyntaxKind {
    Interface,
    Alias,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TypeDeclarationExport {
    Local,
    Named,
    Default,
}

#[derive(Debug, PartialEq, Eq)]
pub struct TypeBinders {
    pub span: Span,
    pub names: Vec<CompactString>,
}

/// Type-space heads from the original Program. Value-only variable/function
/// declarations are deliberately absent; they do not shadow global type utilities.
#[derive(Debug, PartialEq, Eq)]
pub struct TypeScopeBinding {
    pub name: CompactString,
    pub span: Span,
    pub kind: TypeScopeBindingKind,
}
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TypeScopeBindingKind {
    Import { type_only: bool },
    ImportEquals { type_only: bool },
    Class,
    Enum,
    Namespace,
    Alias,
    Interface,
}
