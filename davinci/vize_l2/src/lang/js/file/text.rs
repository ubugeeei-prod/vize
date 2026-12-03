//! Opt-in File construction keeps its canonical tree and semantic ledger owned.
//!
//! No ordinary region, raw header factory, finished File or mutable parts can
//! enter this producer. Original-source/native admission remains independent.

use super::{L2IrObserver, NoObserver, ProgramInput, ProgramInputError, ProgramScope};
use crate::artifact::{
    ClosedTextHeader, CompleteTextFile, PreparedTextAttributes, RejectedTextTemplate,
    SemanticBuilder, SemanticRegion, TextBuildError,
};
use crate::expr::{ExprRef, JsExpr};
use crate::file::build::{L2Script, ScopedResolution};
use crate::file::{
    L2IrIssue, L2IrIssueKind, ScopeId, ScriptUnit, ScriptUnitId, TemplateIssue, TemplatePolicy,
    TemplateScope, TemplateWalk,
};
use crate::op::Namespace;
use crate::provenance::ProvenanceRecord;
use crate::resolution::{BindingId, BindingLookup, ResolutionErrorKind, ResolutionTable};
use vize_l0::{Allocator, Span, id::NodeId};

/// This owner starts with a fresh semantic builder; no raw producer is lent.
/// Its text certificate describes current storage, never native/source admission.
/// A finished ordinary File cannot be supplied as a finish input:
///
/// ```compile_fail,E0061
/// use vize_l0::Allocator;
/// use vize_l2::lang::js::{L2IrProducer, TextIrProducer};
/// let arena = Allocator::new();
/// let ordinary = L2IrProducer::new(&arena, "").unwrap().finish().unwrap();
/// TextIrProducer::new(&arena, "").unwrap().finish(ordinary);
/// ```
pub struct TextIrProducer<'a> {
    canonical: SemanticBuilder<'a>,
    facts: L2Script<'a>,
    source: &'a str,
    #[cfg(feature = "lexical-arrow-initializers")]
    lexical_arrow_initializers: bool,
}

/// Retain the partial artifact and every normally owned File fact on refusal.
pub struct RejectedTextFile<'a> {
    pub template: RejectedTextTemplate<'a>,
    facts: L2Script<'a>,
}
impl core::fmt::Debug for RejectedTextFile<'_> {
    fn fmt(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        f.debug_struct("RejectedTextFile")
            .field("template", &self.template)
            .field("script_units", &self.facts.units.len())
            .field("issues", &self.facts.issues.len())
            .field("template_issues", &self.facts.template_issues.len())
            .finish()
    }
}
impl RejectedTextFile<'_> {
    pub fn source(&self) -> &str {
        self.template.parts.source
    }
    pub fn scopes(&self) -> &[crate::file::Scope] {
        &self.facts.scopes
    }
    pub fn declarations(&self) -> &[crate::file::Declaration] {
        &self.facts.declarations
    }
    pub fn template_interruption(&self) -> Option<TemplateIssue> {
        self.facts.template_walk.interruption()
    }
    pub fn units(&self) -> &[ScriptUnit] {
        &self.facts.units
    }
    pub fn issues(&self) -> &[L2IrIssue] {
        &self.facts.issues
    }
    pub fn template_issues(&self) -> &[TemplateIssue] {
        &self.facts.template_issues
    }
}

impl<'a> TextIrProducer<'a> {
    pub fn new(
        allocator: &'a Allocator,
        source: &'a str,
    ) -> Result<Self, crate::artifact::L2TemplateError> {
        Ok(Self {
            canonical: SemanticBuilder::new(allocator, source)?,
            facts: L2Script::new(source),
            source,
            #[cfg(feature = "lexical-arrow-initializers")]
            lexical_arrow_initializers: false,
        })
    }

    pub fn program(
        &mut self,
        input: ProgramInput<'_, 'a>,
        scope: ProgramScope,
    ) -> Result<ScriptUnitId, ProgramInputError> {
        self.program_observed(input, scope, &mut NoObserver)
            .map(|(unit, _)| unit)
    }

    pub fn program_observed<O: L2IrObserver<'a>>(
        &mut self,
        input: ProgramInput<'_, 'a>,
        scope: ProgramScope,
        observer: &mut O,
    ) -> Result<(ScriptUnitId, ScopeId), ProgramInputError> {
        let result = super::program_recorded(
            self.source,
            &mut self.facts,
            input,
            scope,
            observer,
            #[cfg(feature = "lexical-arrow-initializers")]
            self.lexical_arrow_initializers,
        );
        if let Err(error) = result {
            self.canonical.refuse(TextBuildError::ProgramInput {
                span: error.span,
                kind: error.kind,
            });
        }
        result
    }

    /// The callback cannot extract a raw or mutable finished region/owner.
    /// A borrowed construction capability cannot escape its callback:
    ///
    /// ```compile_fail,E0521
    /// use vize_l0::Allocator;
    /// use vize_l2::{file::{Declaration, TemplatePolicy, TemplateScope}, lang::js::TextIrProducer};
    /// #[derive(Clone, Copy)] struct Visible;
    /// impl TemplatePolicy for Visible { fn visible(self, _: &Declaration) -> bool { true } }
    /// let arena = Allocator::new();
    /// let mut producer = TextIrProducer::new(&arena, "").unwrap();
    /// let mut retained = None;
    /// producer.template_region(TemplateScope::Root, Visible, |region| { retained = Some(region); }).unwrap();
    /// producer.finish().unwrap();
    /// retained.unwrap().source();
    /// ```
    pub fn template_region<P: TemplatePolicy, T>(
        &mut self,
        selection: TemplateScope,
        policy: P,
        visit: impl FnOnce(&mut TextTemplateRegion<'_, '_, 'a, P>) -> T,
    ) -> Result<T, L2IrIssueKind> {
        let scope = match selection {
            TemplateScope::Root => ScopeId(0),
            TemplateScope::LastUnit => {
                let Some(unit) = self.facts.units.last() else {
                    self.canonical.refuse(TextBuildError::Tree(
                        crate::artifact::L2TemplateError::InvalidSpan {
                            node: None,
                            span: Span::new(0, 0),
                        },
                    ));
                    return Err(L2IrIssueKind::InvalidSpan);
                };
                unit.scope
            }
        };
        let end = match u32::try_from(self.source.len()) {
            Ok(end) => end,
            Err(_) => {
                self.canonical.refuse(TextBuildError::Tree(
                    crate::artifact::L2TemplateError::SourceLimit,
                ));
                return Err(L2IrIssueKind::InvalidSpan);
            }
        };
        let mut canonical = self.canonical.region();
        let mut region = TextTemplateRegion {
            canonical: &mut canonical,
            facts: &mut self.facts,
            scope,
            policy,
            source: self.source,
        };
        // Arm before lending the factory, including callbacks before first mint.
        // This closes only this File's interruption state, never native/source
        // admission. A caught unwind remains sticky through later callbacks.
        Ok(region.with_walk(Span::new(0, end), visit))
    }

    pub fn finish(mut self) -> Result<CompleteTextFile<'a>, RejectedTextFile<'a>> {
        if let Some(issue) = self.facts.template_walk.interruption() {
            self.canonical
                .refuse(TextBuildError::InterruptedFile { span: issue.span });
        }
        match self.canonical.finish() {
            Ok(template) => Ok(template.into_file(self.facts)),
            Err(template) => Err(RejectedTextFile {
                template,
                facts: self.facts,
            }),
        }
    }

    #[cfg(feature = "lexical-arrow-initializers")]
    pub fn enable_lexical_arrow_initializers(&mut self) {
        self.lexical_arrow_initializers = true;
    }
}

/// A scoped File factory with no ordinary/raw factory trait implementation.
/// Raw attributes cannot bypass per-slot semantic preparation:
///
/// ```compile_fail,E0308
/// use vize_l0::{Allocator, Span, Vec};
/// use vize_l2::{file::{Declaration, TemplatePolicy, TemplateScope}, lang::js::TextIrProducer, op::{Attribute, Namespace}};
/// #[derive(Clone, Copy)] struct Visible;
/// impl TemplatePolicy for Visible { fn visible(self, _: &Declaration) -> bool { true } }
/// let arena = Allocator::new();
/// let mut producer = TextIrProducer::new(&arena, "").unwrap();
/// producer.template_region(TemplateScope::Root, Visible, |region| {
///     let attrs = Vec::<Attribute<'_>>::new_in(&&arena);
///     region.element("x", Namespace::Html, attrs, Span::new(0, 0), |_, _| {});
/// }).unwrap();
/// ```
pub struct TextTemplateRegion<'s, 'b, 'a, P: TemplatePolicy> {
    canonical: &'s mut SemanticRegion<'b, 'a>,
    facts: &'s mut L2Script<'a>,
    scope: ScopeId,
    policy: P,
    source: &'a str,
}

struct Lookup<'f, 'a, P> {
    facts: &'f L2Script<'a>,
    scope: ScopeId,
    policy: P,
}
impl<P: TemplatePolicy> BindingLookup for Lookup<'_, '_, P> {
    fn lookup(&self, name: &str) -> Option<BindingId> {
        let id = self
            .facts
            .lookup(self.scope, name, crate::file::Namespace::Value)?;
        if let Some(declaration) = self.facts.declarations.get(id.index() as usize) {
            self.policy.visible(declaration).then_some(id)
        } else {
            self.policy
                .visible_template(&self.facts.template_declaration(id)?)
                .then_some(id)
        }
    }
}

struct WalkGuard<'g, 's, 'b, 'a, P: TemplatePolicy> {
    region: &'g mut TextTemplateRegion<'s, 'b, 'a, P>,
    previous: TemplateWalk,
    armed: bool,
}
impl<P: TemplatePolicy> Drop for WalkGuard<'_, '_, '_, '_, P> {
    fn drop(&mut self) {
        if self.armed {
            self.region.facts.template_walk.interrupt();
        }
    }
}

impl<'a, P: TemplatePolicy> TextTemplateRegion<'_, '_, 'a, P> {
    pub fn source(&self) -> &'a str {
        self.source
    }
    pub fn attributes(&self) -> PreparedTextAttributes<'a> {
        self.canonical.attributes()
    }

    fn with_walk<T>(&mut self, span: Span, operation: impl FnOnce(&mut Self) -> T) -> T {
        let previous = self.facts.template_walk.enter(span);
        let mut guard = WalkGuard {
            region: self,
            previous,
            armed: true,
        };
        let result = operation(guard.region);
        guard.region.facts.template_walk.complete(guard.previous);
        guard.armed = false;
        result
    }

    fn reject(&mut self, span: Span, kind: L2IrIssueKind) -> TextBuildError {
        self.facts.template_issues.push(TemplateIssue {
            node: None,
            span,
            kind,
        });
        let error = TextBuildError::Tree(crate::artifact::L2TemplateError::InvalidSpan {
            node: None,
            span,
        });
        self.canonical.refuse(error);
        error
    }

    fn resolve(
        &mut self,
        expression: &'a JsExpr<'a>,
        span: Span,
    ) -> Result<ResolutionTable<'a>, TextBuildError> {
        if !expression.matches_authored_source(self.source) {
            return Err(self.reject(span, L2IrIssueKind::InvalidSource));
        }
        let lookup = Lookup {
            facts: self.facts,
            scope: self.scope,
            policy: self.policy,
        };
        #[cfg(feature = "lexical-arrow-initializers")]
        let result = if self.facts.expressions.in_arena {
            crate::resolution::sink::arena::resolve(self.canonical.allocator(), expression, &lookup)
        } else {
            crate::resolution::resolve_expression(expression, &lookup)
        };
        #[cfg(not(feature = "lexical-arrow-initializers"))]
        let result = crate::resolution::resolve_expression(expression, &lookup);
        result.map_err(|error| {
            self.reject(
                expression.authored_span(error.span).unwrap_or(span),
                match error.kind {
                    ResolutionErrorKind::MissingBinding => L2IrIssueKind::UnresolvedReference,
                    ResolutionErrorKind::InvalidSpan => L2IrIssueKind::InvalidSpan,
                    ResolutionErrorKind::TraversalLimit => L2IrIssueKind::BindingLimit,
                    ResolutionErrorKind::UnsupportedSyntax => L2IrIssueKind::UnsupportedSyntax,
                },
            )
        })
    }

    pub fn text(&mut self, text: &'a str, span: Span) -> Result<NodeId, TextBuildError> {
        self.canonical.text(text, span)
    }
    pub fn comment(&mut self, text: &'a str, span: Span) -> Result<NodeId, TextBuildError> {
        self.canonical.comment(text, span)
    }
    pub fn record(&mut self, record: ProvenanceRecord) -> Result<(), TextBuildError> {
        self.canonical.record(record)
    }

    pub fn interpolation(
        &mut self,
        expression: &'a JsExpr<'a>,
        span: Span,
    ) -> Result<NodeId, TextBuildError> {
        self.with_walk(span, |region| {
            let table = region.resolve(expression, span)?;
            let node = region
                .canonical
                .interpolation(ExprRef::Js(expression), span)?;
            region.facts.expressions.insert(
                node,
                ScopedResolution {
                    scope: region.scope,
                    table,
                    #[cfg(feature = "template-operand-queries")]
                    kind: crate::query::TemplateOperandKind::Interpolation,
                },
            );
            Ok(node)
        })
    }

    pub fn bind(
        &mut self,
        name: &'a str,
        name_span: Span,
        expression: &'a JsExpr<'a>,
        span: Span,
    ) -> Result<NodeId, TextBuildError> {
        self.with_walk(span, |region| {
            let table = region.resolve(expression, span)?;
            let node = region
                .canonical
                .bind(name, name_span, ExprRef::Js(expression), span)?;
            region.facts.expressions.insert(
                node,
                ScopedResolution {
                    scope: region.scope,
                    table,
                    #[cfg(feature = "template-operand-queries")]
                    kind: crate::query::TemplateOperandKind::Bind,
                },
            );
            Ok(node)
        })
    }

    pub fn element(
        &mut self,
        tag: &'a str,
        namespace: Namespace,
        attributes: PreparedTextAttributes<'a>,
        span: Span,
        children: impl FnOnce(&mut TextTemplateRegion<'_, '_, 'a, P>, NodeId),
    ) -> Result<NodeId, TextBuildError> {
        self.element_observed(tag, namespace, attributes, span, children, |_| {})
    }

    pub fn element_observed(
        &mut self,
        tag: &'a str,
        namespace: Namespace,
        attributes: PreparedTextAttributes<'a>,
        span: Span,
        children: impl FnOnce(&mut TextTemplateRegion<'_, '_, 'a, P>, NodeId),
        observed: impl FnOnce(ClosedTextHeader<'_, 'a>),
    ) -> Result<NodeId, TextBuildError> {
        self.with_walk(span, |file| {
            let Self {
                canonical,
                facts,
                scope,
                policy,
                source,
            } = file;
            canonical.element_observed(
                tag,
                namespace,
                attributes,
                span,
                |child, node| {
                    children(
                        &mut TextTemplateRegion {
                            canonical: child,
                            facts,
                            scope: *scope,
                            policy: *policy,
                            source,
                        },
                        node,
                    );
                },
                observed,
            )
        })
    }

    pub fn component(
        &mut self,
        name: &'a str,
        attributes: PreparedTextAttributes<'a>,
        span: Span,
        children: impl FnOnce(&mut TextTemplateRegion<'_, '_, 'a, P>, NodeId),
    ) -> Result<NodeId, TextBuildError> {
        self.component_observed(name, attributes, span, children, |_| {})
    }

    pub fn component_observed(
        &mut self,
        name: &'a str,
        attributes: PreparedTextAttributes<'a>,
        span: Span,
        children: impl FnOnce(&mut TextTemplateRegion<'_, '_, 'a, P>, NodeId),
        observed: impl FnOnce(ClosedTextHeader<'_, 'a>),
    ) -> Result<NodeId, TextBuildError> {
        self.with_walk(span, |file| {
            let Self {
                canonical,
                facts,
                scope,
                policy,
                source,
            } = file;
            canonical.component_observed(
                name,
                attributes,
                span,
                |child, node| {
                    facts.template_issues.push(TemplateIssue {
                        node: Some(node),
                        span,
                        kind: L2IrIssueKind::UnsupportedComponent,
                    });
                    children(
                        &mut TextTemplateRegion {
                            canonical: child,
                            facts,
                            scope: *scope,
                            policy: *policy,
                            source,
                        },
                        node,
                    );
                },
                observed,
            )
        })
    }
}

#[cfg(test)]
mod tests;
