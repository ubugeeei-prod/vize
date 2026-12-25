//! Crate-private construction capability fed only by real language events.

use super::{
    Declaration, DeclarationKind, Export, Import, InitializerKind, L2Ir, L2IrIssue, L2IrIssueKind,
    Namespace, Reference, ReferenceTarget, RejectedL2Ir, Scope, ScopeId, ScriptProfile, ScriptUnit,
    ScriptUnitId, TemplateIssue, records::ProgramOrigin,
};
use crate::artifact::{Builder, L2TemplateError};
use crate::resolution::{BindingId, ResolutionTable};
use alloc::{boxed::Box, collections::BTreeMap, vec::Vec};
use vize_shared_lib::{Allocator, Span, String, id::NodeId, side_table::SideTable};

pub(crate) struct L2Script<'a> {
    pub units: Vec<ScriptUnit>,
    pub scopes: Vec<Scope>,
    pub declarations: Vec<Declaration>,
    pub references: Vec<Reference>,
    pub exports: Vec<Export>,
    pub imports: Vec<Import>,
    pub issues: Vec<L2IrIssue>,
    pub expressions: ExpressionTable<'a>,
    pub handlers: SideTable<super::handler::HandlerRecord<'a>>,
    pub rejected_handlers: Vec<super::RejectedL2IrHandler<'a>>,
    pub pending_handlers: Vec<super::handler::PendingHandler<'a>>,
    pub for_heads: SideTable<super::for_head::ForRecord<'a>>,
    pub pending_for_heads: Vec<super::for_head::PendingFor<'a>>,
    pub rejected_for_heads: Vec<super::RejectedL2IrFor<'a>>,
    pub template_declarations: Vec<super::for_head::TemplateDeclarationRow>,
    pub template_issues: Vec<TemplateIssue>,
    pub template_walk: super::template::TemplateWalk,
    pub setup_annotations: Option<Box<crate::lang::js::file::setup::SetupAnnotationStorage>>,
    pub native_attribute_values: Vec<super::NativeL2IrAttributeValue<'a>>,
    pub native_interpolations: Vec<super::NativeL2IrInterpolation<'a>>,
    pub native_interpolation_failures: Vec<super::NativeL2IrInterpolationFailure<'a>>,
    pub native_interpolation_nodes: SideTable<usize>,
    pub native_text_values: Vec<super::NativeL2IrTextValue<'a>>,
    pub conditional_storage: Option<Box<super::conditional::ConditionalStorage<'a>>>,
    pub model_storage: Option<Box<super::model::ModelStorage<'a>>>,
    names: Vec<Names>,
}

pub(crate) struct ScopedResolution<'a> {
    pub scope: ScopeId,
    pub table: ResolutionTable<'a>,
    #[cfg(feature = "template-operand-queries")]
    pub kind: crate::query::TemplateOperandKind,
}

#[derive(Default)]
struct Names {
    value_names: BTreeMap<String, BindingId>,
    type_names: BTreeMap<String, BindingId>,
}
mod template;

/// The neutral owner builder exposes only actual checked tree factories.
pub struct L2IrBuilder<'a> {
    pub(crate) source: &'a str,
    pub(crate) canonical: Builder<'a>,
    pub(crate) facts: L2Script<'a>,
}

impl<'a> L2IrBuilder<'a> {
    pub fn new(allocator: &'a Allocator, source: &'a str) -> Result<Self, L2TemplateError> {
        let canonical = Builder::new(allocator, source)?;
        Ok(Self {
            source,
            canonical,
            facts: L2Script::new(source),
        })
    }

    pub fn text(&mut self, content: &'a str, span: Span) -> Result<NodeId, L2TemplateError> {
        self.canonical.text(content, span)
    }

    pub fn comment(&mut self, content: &'a str, span: Span) -> Result<NodeId, L2TemplateError> {
        self.canonical.comment(content, span)
    }

    /// Transfer factory-checked fields; no second tree/count/validation walk.
    pub fn finish(self) -> Result<L2Ir<'a>, RejectedL2Ir<'a>> {
        match self.canonical.finish() {
            Ok(artifact) => Ok(L2Ir::from_producer(artifact, self.facts)),
            Err(artifact) => Err(RejectedL2Ir {
                artifact,
                facts: Box::new(self.facts),
            }),
        }
    }
}

pub(crate) struct DeclarationSite<'a> {
    pub unit: ScriptUnitId,
    pub scope: ScopeId,
    pub name: &'a str,
    pub span: Span,
    pub namespace: Namespace,
    pub kind: DeclarationKind,
    pub initializer: InitializerKind,
    pub import_source: Option<String>,
    pub imported_name: Option<String>,
    pub direct_program: bool,
}

impl<'a> L2Script<'a> {
    pub(crate) fn new(source: &str) -> Self {
        Self {
            units: Vec::new(),
            scopes: alloc::vec![Scope {
                id: ScopeId(0),
                parent: None,
                span: Span::new(0, source.len() as u32),
            }],
            declarations: Vec::new(),
            references: Vec::new(),
            exports: Vec::new(),
            imports: Vec::new(),
            issues: Vec::new(),
            expressions: ExpressionTable::new(),
            handlers: SideTable::new(),
            rejected_handlers: Vec::new(),
            pending_handlers: Vec::new(),
            for_heads: SideTable::new(),
            pending_for_heads: Vec::new(),
            rejected_for_heads: Vec::new(),
            template_declarations: Vec::new(),
            template_issues: Vec::new(),
            template_walk: super::template::TemplateWalk::Idle,
            setup_annotations: None,
            native_attribute_values: Vec::new(),
            native_interpolations: Vec::new(),
            native_interpolation_failures: Vec::new(),
            native_interpolation_nodes: SideTable::new(),
            native_text_values: Vec::new(),
            conditional_storage: None,
            model_storage: None,
            names: alloc::vec![Names::default()],
        }
    }

    pub(crate) fn issue(&mut self, unit: ScriptUnitId, span: Span, kind: L2IrIssueKind) {
        self.issues.push(L2IrIssue { unit, span, kind });
    }

    pub(crate) fn unit(
        &mut self,
        index: u32,
        span: Span,
        profile: ScriptProfile,
        nested: bool,
        origin: ProgramOrigin,
    ) -> Option<(ScriptUnitId, ScopeId)> {
        let unit = ScriptUnitId(index);
        if self.units.iter().any(|existing| existing.id == unit) {
            self.issue(unit, span, L2IrIssueKind::DuplicateUnit);
            return None;
        }
        let scope = if nested {
            self.child_scope(unit, ScopeId(0), span)?
        } else {
            ScopeId(0)
        };
        self.units
            .push(ScriptUnit::new(unit, span, profile, scope, origin));
        Some((unit, scope))
    }

    /// Only the checked language producer introduces a real lexical boundary.
    pub(crate) fn child_scope(
        &mut self,
        unit: ScriptUnitId,
        parent: ScopeId,
        span: Span,
    ) -> Option<ScopeId> {
        if self.scopes.get(parent.index() as usize).is_none() {
            self.issue(unit, span, L2IrIssueKind::InvalidSpan);
            return None;
        }
        let Ok(index) = u32::try_from(self.scopes.len()) else {
            self.issue(unit, span, L2IrIssueKind::BindingLimit);
            return None;
        };
        let id = ScopeId(index);
        self.scopes.push(Scope {
            id,
            parent: Some(parent),
            span,
        });
        self.names.push(Names::default());
        Some(id)
    }

    pub(crate) fn declare(&mut self, site: DeclarationSite<'_>) -> Option<BindingId> {
        let Some(names) = self.names.get_mut(site.scope.index() as usize) else {
            self.issue(site.unit, site.span, L2IrIssueKind::InvalidSpan);
            return None;
        };
        let map = match site.namespace {
            Namespace::Value => &mut names.value_names,
            Namespace::Type => &mut names.type_names,
        };
        if map.contains_key(site.name) {
            self.issue(site.unit, site.span, L2IrIssueKind::DuplicateDeclaration);
            return None;
        }
        let Ok(index) = u32::try_from(self.declarations.len()) else {
            self.issue(site.unit, site.span, L2IrIssueKind::BindingLimit);
            return None;
        };
        if !template::script_binding_available(index, self.template_declarations.len()) {
            self.issue(site.unit, site.span, L2IrIssueKind::BindingLimit);
            return None;
        }
        let id = BindingId::new(index);
        map.insert(String::from(site.name), id);
        self.declarations.push(Declaration {
            id,
            unit: site.unit,
            scope: site.scope,
            name: String::from(site.name),
            span: site.span,
            namespace: site.namespace,
            kind: site.kind,
            initializer: site.initializer,
            import_source: site.import_source,
            imported_name: site.imported_name,
            origin: super::records::DeclarationOrigin::new(site.direct_program),
        });
        if site.direct_program
            && site.namespace == Namespace::Value
            && super::vue::reserved(site.name)
            && let Some(unit) = self.units.iter_mut().find(|unit| unit.id == site.unit)
        {
            unit.origin.reserved_binding = true;
        }
        Some(id)
    }

    pub(crate) fn lookup(
        &self,
        scope: ScopeId,
        name: &str,
        namespace: Namespace,
    ) -> Option<BindingId> {
        lookup(&self.names, &self.scopes, scope, name, namespace)
    }

    /// Close only accepted pending rows; no AST/tree/sealing walk is added.
    pub(crate) fn resolve_references(&mut self, first: usize, first_export: usize) {
        for reference in self.references.iter_mut().skip(first) {
            if let Some(binding) = lookup(
                &self.names,
                &self.scopes,
                reference.scope,
                reference.name.as_str(),
                reference.namespace,
            ) {
                reference.target = ReferenceTarget::Resolved(binding);
            } else {
                self.issues.push(L2IrIssue {
                    unit: reference.unit,
                    span: reference.span,
                    kind: L2IrIssueKind::UnresolvedReference,
                });
            }
        }
        for export in self.exports.iter_mut().skip(first_export) {
            if let Some(reference) = export
                .local_reference
                .and_then(|index| self.references.get(index))
                && let ReferenceTarget::Resolved(binding) = reference.target
            {
                export.local = Some(binding);
            }
        }
    }
}

fn lookup(
    names: &[Names],
    scopes: &[Scope],
    mut scope: ScopeId,
    name: &str,
    namespace: Namespace,
) -> Option<BindingId> {
    loop {
        let names = names.get(scope.index() as usize)?;
        let map = match namespace {
            Namespace::Value => &names.value_names,
            Namespace::Type => &names.type_names,
        };
        if let Some(binding) = map.get(name) {
            return Some(*binding);
        }
        scope = scopes.get(scope.index() as usize)?.parent?;
    }
}

#[cfg(not(feature = "lexical-arrow-initializers"))]
type ExpressionTable<'a> = SideTable<ScopedResolution<'a>>;
#[cfg(feature = "lexical-arrow-initializers")]
mod expression_table;
#[cfg(feature = "lexical-arrow-initializers")]
use expression_table::ExpressionTable;
