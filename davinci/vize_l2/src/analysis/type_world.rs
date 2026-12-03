//! Neutral module identities, lexical bindings and ordered public-type lookup.
//!
//! These mutable rows do not carry original-program or native-completeness
//! authority. An original-owner carrier remains a separate lowerer product.
mod resolve;
use alloc::vec::Vec;
pub use resolve::{resolve, resolve_import};
use vize_l0::{CompactString, FxHashMap, FxHashSet};

/// A borrowed row view. Implementing it does not create an original-owner
/// carrier or turn externally mutable rows into native observations.
pub trait TypeModules {
    fn module(&self, identity: &str) -> Option<&TypeModule>;
    /// Optional neutral lexical-scope evidence. The compatibility facade keeps
    /// its established row-only behavior through this provided default. A
    /// retained native owner can refuse an original binding collision before
    /// resolution follows an import or selects a local declaration.
    fn lexical_refusal(&self, _identity: &str, _binding: &str) -> Option<UnknownTypeReason> {
        None
    }
}

#[derive(Debug, Clone, Default)]
pub struct TypeModule {
    pub declarations: FxHashMap<CompactString, TypeDeclaration>,
    /// Declaration merging needs semantic elaboration; never select one part.
    pub unsupported_declarations: FxHashSet<CompactString>,
    pub unsupported_contracts: FxHashMap<CompactString, Vec<CompactString>>,
    pub imports: FxHashMap<CompactString, TypeImport>,
    pub exports: FxHashMap<CompactString, TypeExportBinding>,
    pub star_exports: Vec<TypeModuleReference>,
    pub direct_imports: FxHashMap<CompactString, TypeModuleReference>,
    /// False when parsing failed or a bounded traversal could not load a file.
    pub complete: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct TypeDeclarationId {
    pub module: CompactString,
    pub name: CompactString,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TypeDeclaration {
    pub kind: TypeDeclarationKind,
    pub body: CompactString,
    pub extends: Vec<CompactString>,
    /// Includes constraints, defaults and variance modifiers.
    pub type_parameters: Option<CompactString>,
    /// Exact declaration text, without the enclosing export statement.
    pub declaration_source: CompactString,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TypeDeclarationKind {
    Interface,
    Alias,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TypeModuleReference {
    pub specifier: CompactString,
    /// Canonical resolved module identity; absent means resolution failed.
    pub module: Option<CompactString>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TypeImport {
    pub target: TypeModuleReference,
    /// None represents a namespace import.
    pub exported: Option<CompactString>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TypeExportBinding {
    Local(CompactString),
    Forward {
        target: TypeModuleReference,
        exported: CompactString,
    },
    Namespace(TypeModuleReference),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TypeLookup {
    Found(TypeDeclarationId),
    Unknown(UnknownTypeReference),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UnknownTypeReference {
    pub module: CompactString,
    pub name: CompactString,
    pub reason: UnknownTypeReason,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UnknownTypeReason {
    Unbound,
    MissingModule,
    IncompleteModule,
    UnsupportedQualification,
    UnsupportedDeclaration,
    AmbiguousExport,
    ResolutionCycle,
    ResolutionLimit,
}
