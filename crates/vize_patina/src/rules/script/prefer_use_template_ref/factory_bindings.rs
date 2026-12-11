//! Resolved bindings of the selected canonical factory references.
//!
//! Keep spans while collecting candidates: a later semantic build fills the
//! AST's reference IDs. Read those IDs afterwards, once per program, without
//! retaining a callback-local AST borrow or walking the file per candidate.

use crate::script_pass::{NodeRule, Root, ScriptPass, TypeSyntax, Walk};
use oxc_ast::ast::{IdentifierReference, Program};
use oxc_ast::{AstKind, AstType};
use oxc_semantic::Scoping;
use oxc_span::Span;
use vize_l0::{FxHashMap, FxHashSet};

pub(crate) struct FactoryBindings<'s> {
    scoping: &'s Scoping,
    wanted: FxHashSet<Span>,
    bindings: FxHashMap<Span, Option<Span>>,
}

impl<'s> FactoryBindings<'s> {
    pub(super) fn collect(
        program: &Program<'_>,
        scoping: &'s Scoping,
        references: impl Iterator<Item = Span>,
    ) -> Self {
        let wanted: FxHashSet<Span> = references.collect();
        let bindings = Self {
            scoping,
            wanted: wanted.clone(),
            bindings: FxHashMap::default(),
        };
        match ScriptPass::walk(bindings, Root::Program(program)) {
            Some((bindings, _)) => bindings,
            None => Self {
                scoping,
                wanted,
                bindings: FxHashMap::default(),
            },
        }
    }

    /// Only a reference reaching this exact import can use its module identity.
    pub(super) fn reaches(&self, reference: Span, import: Span) -> bool {
        self.bindings.get(&reference) == Some(&Some(import))
    }

    /// A normal-script import is global to the separately parsed setup block.
    /// A local binding in that block must still prevent this sibling fallback.
    pub(super) fn unresolved(&self, reference: Span) -> bool {
        self.bindings.get(&reference) == Some(&None)
    }
}

impl<'a> FactoryBindings<'_> {
    fn on_identifier_reference(&mut self, identifier: &IdentifierReference<'a>) {
        if !self.wanted.contains(&identifier.span) {
            return;
        }
        if let Some(reference) = identifier.reference_id.get() {
            let binding = self
                .scoping
                .get_reference(reference)
                .symbol_id()
                .map(|symbol| self.scoping.symbol_span(symbol));
            self.bindings.insert(identifier.span, binding);
        }
    }
}

impl<'a> NodeRule<'a> for FactoryBindings<'_> {
    const ENTER: &'static [AstType] = &[AstType::IdentifierReference];
    const TYPES: TypeSyntax = TypeSyntax::All;

    fn enter(
        &mut self,
        kind: AstKind<'a>,
        _result: &mut crate::rules::script::ScriptLintResult,
    ) -> Walk {
        match kind {
            AstKind::IdentifierReference(it) => {
                self.on_identifier_reference(it);
                return Walk::Skip;
            }
            _ => {}
        }
        Walk::Children
    }
}
