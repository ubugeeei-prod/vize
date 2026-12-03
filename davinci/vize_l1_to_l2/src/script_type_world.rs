//! Original declaration contracts; no string parser or compatibility input.
//!
//! This staged producer is explicit and does not activate any compiler path.
//! It copies the selected original block once and allocates neutral syntax
//! rows and cooked keys. Declaration subtrees are observed separately from
//! lexical head facts; this is not a zero-allocation or shared-walk claim.
//! Its compatibility module projection duplicates raw declaration bodies and
//! names in maps. Arc publication shares those rows until a caller uses COW.
#[cfg(test)]
mod admitted_tests;
mod expression;
mod input;
mod sfc;
pub use sfc::{
    OriginalSfcTypeBlock, OriginalSfcTypeModule, RetainedSfcTypeBlock, RetainedSfcTypeModule,
    SfcTypeModuleError,
};
#[cfg(test)]
mod module_tests;
mod query;
#[cfg(test)]
mod query_tests;
#[cfg(test)]
mod tests;

use alloc::{sync::Arc, vec::Vec};
use input::DeclarationInput;
use oxc_ast::ast::{
    Declaration, ExportDefaultDeclarationKind, Statement, TSInterfaceDeclaration,
    TSModuleDeclarationName, TSTypeAliasDeclaration, TSTypeParameterDeclaration,
};
use oxc_span::SourceType;
use vize_l0::{CompactString, FxHashSet, SourceBlock, Span};
use vize_l1::embed::authored_program::{
    AuthoredProgram,
    declarations::{
        AdmittedDeclarationError, AdmittedScriptDeclarations, DeclarationSyntaxError,
        ScriptDeclarationKind, ScriptDeclarations,
    },
};
use vize_l1::embed::syntax::EmbedSyntax;
use vize_l2::analysis::type_contracts::{
    TypeBinders, TypeDeclarationExport, TypeDeclarationSyntax, TypeDeclarationSyntaxKind,
    TypeExpression, TypeExpressionKind, TypeScopeBinding, TypeScopeBindingKind,
};
use vize_l2::analysis::type_world::TypeModule;

/// Only an original Program can create this immutable declaration carrier.
/// In particular, a mutable compatibility world cannot supply native facts.
pub struct OriginalTypeDeclarations {
    source: CompactString,
    block_span: Span,
    requested_profile: SourceType,
    resolved_profile: SourceType,
    declarations: Vec<TypeDeclarationSyntax>,
    scope_bindings: Vec<TypeScopeBinding>,
    scope_issues: Vec<Span>,
    rows: Arc<TypeModule>,
    needed_imports: FxHashSet<CompactString>,
}
struct DeclarationObservation {
    declarations: Vec<TypeDeclarationSyntax>,
    scope_issues: Vec<Span>,
}

/// One source frame before publication of module-wide rows. Ordinary/setup
/// Programs contribute these parts through the same original head callback.
struct ObservationParts {
    source: CompactString,
    block_span: Span,
    requested_profile: SourceType,
    resolved_profile: SourceType,
    declarations: Vec<TypeDeclarationSyntax>,
    scope_bindings: Vec<TypeScopeBinding>,
    scope_issues: Vec<Span>,
}

/// A query borrows its actual carrier; its constructor and row index are private.
pub struct DeclarationTypeQuery<'a> {
    owner: &'a OriginalTypeDeclarations,
    index: usize,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OriginalTypeQueryError {
    ForeignOwner,
}

impl OriginalTypeDeclarations {
    pub fn observe(original: &AuthoredProgram<'_>) -> Result<Self, DeclarationSyntaxError> {
        // Refuse recovery before publishing even an earlier valid declaration.
        // The caller retains the whole original AST and its full diagnostics.
        let heads = ScriptDeclarations::new(original)?;
        Ok(Self::observe_input(DeclarationInput::Authored(heads)))
    }

    /// Consume the actual admitted syntax loan and its original source frame.
    /// This does not grant semantic File, unit, emitter or snapshot authority.
    pub fn observe_admitted<'p, 'a>(
        original: &'p EmbedSyntax<'a>,
        block: SourceBlock<'a>,
    ) -> Result<Self, AdmittedDeclarationError> {
        let heads = AdmittedScriptDeclarations::new(original, block)?;
        Ok(Self::observe_input(DeclarationInput::Admitted(heads)))
    }

    fn observe_input(input: DeclarationInput<'_, '_>) -> Self {
        let mut module =
            crate::script_type_module::ModuleObservation::new(input.block().source(), true);
        let observed = Self::observe_parts(input, &mut module);
        let (rows, needed_imports) = module.finish();
        Self {
            source: observed.source,
            block_span: observed.block_span,
            requested_profile: observed.requested_profile,
            resolved_profile: observed.resolved_profile,
            declarations: observed.declarations,
            scope_bindings: observed.scope_bindings,
            scope_issues: observed.scope_issues,
            rows: Arc::new(rows),
            needed_imports,
        }
    }

    fn observe_parts<'p, 'a>(
        input: DeclarationInput<'p, 'a>,
        module: &mut crate::script_type_module::ModuleObservation<'a>,
    ) -> ObservationParts {
        let mut observed = DeclarationObservation {
            declarations: Vec::new(),
            scope_issues: Vec::new(),
        };
        let start = input.block().span().start;
        module.select_source(input.block().source());
        let mut scope_bindings = Vec::new();
        input.visit_with_statements(
            |declaration| {
                let kind = match declaration.kind {
                    ScriptDeclarationKind::Import { type_only } => {
                        TypeScopeBindingKind::Import { type_only }
                    }
                    ScriptDeclarationKind::ImportEquals { type_only } => {
                        TypeScopeBindingKind::ImportEquals { type_only }
                    }
                    ScriptDeclarationKind::Class => TypeScopeBindingKind::Class,
                    ScriptDeclarationKind::Enum => TypeScopeBindingKind::Enum,
                    ScriptDeclarationKind::Namespace => TypeScopeBindingKind::Namespace,
                    ScriptDeclarationKind::TypeAlias => TypeScopeBindingKind::Alias,
                    ScriptDeclarationKind::Interface => TypeScopeBindingKind::Interface,
                    ScriptDeclarationKind::Variable(_) | ScriptDeclarationKind::Function => return,
                };
                scope_bindings.push(TypeScopeBinding {
                    name: CompactString::new(declaration.name),
                    span: declaration.span,
                    kind,
                });
            },
            |statement| {
                module.statement(statement);
                match statement {
                    Statement::TSInterfaceDeclaration(decl) => {
                        observed.interface(decl, TypeDeclarationExport::Local, start);
                    }
                    Statement::TSTypeAliasDeclaration(decl) => {
                        observed.alias(decl, TypeDeclarationExport::Local, start);
                    }
                    Statement::ExportNamedDeclaration(export) => match &export.declaration {
                        Some(Declaration::TSInterfaceDeclaration(decl)) => {
                            observed.interface(decl, TypeDeclarationExport::Named, start);
                        }
                        Some(Declaration::TSTypeAliasDeclaration(decl)) => {
                            observed.alias(decl, TypeDeclarationExport::Named, start);
                        }
                        Some(Declaration::TSModuleDeclaration(module))
                            if matches!(module.id, TSModuleDeclarationName::StringLiteral(_)) =>
                        {
                            observed
                                .scope_issues
                                .push(expression::span(module.span, start));
                        }
                        Some(Declaration::TSGlobalDeclaration(global)) => observed
                            .scope_issues
                            .push(expression::span(global.span, start)),
                        _ => {}
                    },
                    Statement::ExportDefaultDeclaration(export) => {
                        if let ExportDefaultDeclarationKind::TSInterfaceDeclaration(decl) =
                            &export.declaration
                        {
                            observed.interface(decl, TypeDeclarationExport::Default, start);
                        }
                    }
                    Statement::TSGlobalDeclaration(global) => observed
                        .scope_issues
                        .push(expression::span(global.span, start)),
                    Statement::TSModuleDeclaration(module)
                        if matches!(module.id, TSModuleDeclarationName::StringLiteral(_)) =>
                    {
                        observed
                            .scope_issues
                            .push(expression::span(module.span, start))
                    }
                    _ => {}
                }
            },
        );
        ObservationParts {
            source: CompactString::new(input.block().source()),
            block_span: input.block().span(),
            requested_profile: input.requested_profile(),
            resolved_profile: input.resolved_profile(),
            declarations: observed.declarations,
            scope_bindings,
            scope_issues: observed.scope_issues,
        }
    }

    pub fn declarations(&self) -> &[TypeDeclarationSyntax] {
        &self.declarations
    }
    pub fn scope_bindings(&self) -> &[TypeScopeBinding] {
        &self.scope_bindings
    }
    /// Original global/ambient module ranges whose unsupported scope prevents
    /// an unbound name from proving that a built-in utility is unshadowed.
    pub fn scope_issues(&self) -> &[Span] {
        &self.scope_issues
    }
    /// Share the compatibility projection. External mutation requires Arc COW;
    /// these public rows cannot create another original-owner query receipt.
    pub fn compatibility_rows(&self) -> Arc<TypeModule> {
        Arc::clone(&self.rows)
    }
    pub fn needed_imports(&self) -> &FxHashSet<CompactString> {
        &self.needed_imports
    }

    pub const fn block_span(&self) -> Span {
        self.block_span
    }

    pub const fn requested_profile(&self) -> SourceType {
        self.requested_profile
    }
    pub const fn resolved_profile(&self) -> SourceType {
        self.resolved_profile
    }

    /// Read exact authored text in file coordinates, without normalizing it.
    pub fn text(&self, span: Span) -> Option<&str> {
        let start = span.start.checked_sub(self.block_span.start)?;
        let end = span.end.checked_sub(self.block_span.start)?;
        self.source.get(start as usize..end as usize)
    }

    pub fn query(&self, index: usize) -> Option<DeclarationTypeQuery<'_>> {
        self.declarations.get(index)?;
        Some(DeclarationTypeQuery { owner: self, index })
    }

    pub fn expression(
        &self,
        query: &DeclarationTypeQuery<'_>,
    ) -> Result<&TypeExpression, OriginalTypeQueryError> {
        if !core::ptr::eq(self, query.owner) {
            return Err(OriginalTypeQueryError::ForeignOwner);
        }
        // A query can only be created by this immutable carrier.
        Ok(&self.declarations[query.index].body)
    }
}
impl DeclarationObservation {
    fn interface(
        &mut self,
        declaration: &TSInterfaceDeclaration<'_>,
        export: TypeDeclarationExport,
        start: u32,
    ) {
        self.declarations.push(TypeDeclarationSyntax {
            name: CompactString::new(declaration.id.name.as_str()),
            name_span: expression::span(declaration.id.span, start),
            span: expression::span(declaration.span, start),
            kind: TypeDeclarationSyntaxKind::Interface,
            body: TypeExpression {
                span: expression::span(declaration.body.span, start),
                kind: TypeExpressionKind::Members(expression::members(
                    &declaration.body.body,
                    start,
                )),
            },
            extends: declaration
                .extends
                .iter()
                .map(|heritage| expression::heritage(heritage, start))
                .collect(),
            parameters: parameters(declaration.type_parameters.as_deref(), start),
            export,
        });
    }

    fn alias(
        &mut self,
        declaration: &TSTypeAliasDeclaration<'_>,
        export: TypeDeclarationExport,
        start: u32,
    ) {
        self.declarations.push(TypeDeclarationSyntax {
            name: CompactString::new(declaration.id.name.as_str()),
            name_span: expression::span(declaration.id.span, start),
            span: expression::span(declaration.span, start),
            kind: TypeDeclarationSyntaxKind::Alias,
            body: expression::lower(&declaration.type_annotation, start),
            extends: Vec::new(),
            parameters: parameters(declaration.type_parameters.as_deref(), start),
            export,
        });
    }
}

fn parameters(
    parameters: Option<&TSTypeParameterDeclaration<'_>>,
    start: u32,
) -> Option<TypeBinders> {
    parameters.map(|parameters| TypeBinders {
        span: expression::span(parameters.span, start),
        names: parameters
            .params
            .iter()
            .map(|parameter| CompactString::new(parameter.name.name.as_str()))
            .collect(),
    })
}
