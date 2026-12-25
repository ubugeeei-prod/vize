//! The transform-time identifier collector
//! (`vize_atelier_core::steps::expression::collector::IdentifierCollector`),
//! ported without binding metadata: every free identifier outside the
//! transform scope and the allowlist gets `_ctx.`, shorthand properties
//! expand, assignment targets prefix in place. `offset` shifts the walked
//! AST's spans into `source` (0 when the AST was parsed from `source`
//! itself), which is how a retained trimmed-text AST rewrites the padded
//! attribute value the shipped lane held as the node's content.

use alloc::vec::Vec as StdVec;

use oxc_ast::ast as oxc_ast_types;
use oxc_ast_visit::{
    Visit,
    walk::{
        walk_assignment_expression, walk_assignment_target, walk_new_expression,
        walk_object_property, walk_update_expression,
    },
};
use oxc_span::GetSpan;
use oxc_syntax::scope::ScopeFlags;
use vize_shared_lib::String;

mod setup_write;

use super::globals::{is_generated_filter_helper, is_global_allowed};
use super::scope::PrefixScope;
use super::scope_walk::ExpressionScope;

pub(super) struct IdentifierCollector<'s, 'a> {
    scope: &'s PrefixScope<'s>,
    /// The walked text; the inline-mode assignment scan reads it to place
    /// `.value` after the closing parens of `((model) = $event)`.
    pub(super) source: &'a str,
    /// Whether `source` is the wrapped `(content)` parse. The shipped
    /// lane drops a suffix that lands at the very end of *unwrapped*
    /// text, because there the apply loop saw it as out of range.
    wrapped: bool,
    /// Set when a binding was read through `_unref(…)`.
    pub(super) used_unref: bool,
    pub(super) used_is_ref: bool,
    /// Vue key shape retains all expression identifiers, including local
    /// bindings and member names; static object property keys are excluded.
    pub(super) has_identifier_references: bool,
    offset: usize,
    /// Subtracted from every AST position before `offset` is added.
    base: u32,
    local_scopes: StdVec<StdVec<String>>,
    pub(super) rewrites: StdVec<(usize, String)>,
    pub(super) suffix_rewrites: StdVec<(usize, String)>,
    pub(super) assignment_targets: StdVec<usize>,
    /// A helper call inserted at this callee start must remain inside `new`.
    constructor_callee_start: Option<usize>,
}

impl<'s, 'a> IdentifierCollector<'s, 'a> {
    /// The legacy wrapped-parse collector: spans count the synthetic `(`.
    pub(super) fn new(scope: &'s PrefixScope<'s>, source: &'a str) -> Self {
        Self {
            scope,
            source,
            wrapped: true,
            used_unref: false,
            used_is_ref: false,
            has_identifier_references: false,
            offset: 0,
            base: 0,
            local_scopes: alloc::vec![StdVec::new()],
            rewrites: StdVec::new(),
            suffix_rewrites: StdVec::new(),
            assignment_targets: StdVec::new(),
            constructor_callee_start: None,
        }
    }

    /// The retained-AST collector over the bare content, whose AST spans
    /// are `offset` bytes before their position in `source`.
    pub(super) fn new_unwrapped(
        scope: &'s PrefixScope<'s>,
        source: &'a str,
        offset: usize,
        base: u32,
    ) -> Self {
        Self {
            offset,
            base,
            wrapped: false,
            ..Self::new(scope, source)
        }
    }

    fn is_local(&self, name: &str) -> bool {
        self.local_scopes
            .iter()
            .rev()
            .any(|scope| scope.iter().any(|local| local.as_str() == name))
    }

    fn at(&self, position: u32) -> usize {
        position.saturating_sub(self.base) as usize + self.offset
    }

    /// An assignment target wrapped in parens — `((model) = $event)` —
    /// takes its `.value` after the closing parens, so the scan walks
    /// past them. A suffix landing at the very end of unwrapped text is
    /// dropped: the shipped apply loop saw that position as out of range.
    fn push_assignment_value_suffix(&mut self, end: usize) {
        let bytes = self.source.as_bytes();
        let position = end
            + bytes
                .get(end..)
                .unwrap_or_default()
                .iter()
                .take_while(|byte| **byte == b')')
                .count();
        if self.wrapped || position < bytes.len() {
            self.suffix_rewrites
                .push((position, String::from(".value")));
        }
    }

    fn push_prefix(&mut self, position: usize, prefix: &'static str) {
        let entry = (position, String::from(prefix));
        if !self.rewrites.contains(&entry) {
            self.rewrites.push(entry);
        }
    }

    pub(super) fn push_assignment_target(&mut self, position: u32) {
        let position = self.at(position);
        if !self.assignment_targets.contains(&position) {
            self.assignment_targets.push(position);
        }
    }
}

impl<'s, 'a> Visit<'_> for IdentifierCollector<'s, 'a> {
    fn visit_binding_identifier(&mut self, _ident: &oxc_ast_types::BindingIdentifier<'_>) {
        self.has_identifier_references = true;
    }

    fn visit_identifier_reference(&mut self, ident: &oxc_ast_types::IdentifierReference<'_>) {
        self.has_identifier_references = true;
        let name = ident.name.as_str();
        if self.is_local(name) || is_generated_filter_helper(name) {
            return;
        }
        let start = self.at(ident.span.start);
        let end = self.at(ident.span.end);
        let needs_unref = self.scope.needs_unref(name);
        let constructor = self.constructor_callee_start == Some(start);
        let is_assignment_target = self.assignment_targets.contains(&start);
        if is_assignment_target {
            if let Some(prefix) = self.scope.identifier_prefix(name) {
                self.push_prefix(start, prefix);
            }
            if self.scope.inline() && (self.scope.is_ref_binding(name) || needs_unref) {
                self.push_assignment_value_suffix(end);
            }
            return;
        }
        match self.scope.identifier_prefix(name) {
            // `_unref($setup.x)` is unreachable today — `needs_unref`
            // implies inline, where the prefix is never `$setup.` — but
            // the shipped branch order is what decides the other two.
            Some(prefix) if needs_unref && prefix == "$setup." => {
                self.push_prefix(
                    start,
                    if constructor {
                        "(_unref($setup."
                    } else {
                        "_unref($setup."
                    },
                );
                self.suffix_rewrites
                    .push((end, String::from(if constructor { "))" } else { ")" })));
                self.used_unref = true;
            }
            Some(prefix) => self.push_prefix(start, prefix),
            None if self.scope.is_ref_binding(name) => {
                self.suffix_rewrites.push((end, String::from(".value")));
            }
            None if needs_unref => {
                self.push_prefix(start, if constructor { "(_unref(" } else { "_unref(" });
                self.suffix_rewrites
                    .push((end, String::from(if constructor { "))" } else { ")" })));
                self.used_unref = true;
            }
            None => {}
        }
    }

    fn visit_new_expression(&mut self, expr: &oxc_ast_types::NewExpression<'_>) {
        let start = self.at(expr.callee.span().start);
        let previous = self.constructor_callee_start.replace(start);
        walk_new_expression(self, expr);
        self.constructor_callee_start = previous;
    }

    fn visit_member_expression(&mut self, expr: &oxc_ast_types::MemberExpression<'_>) {
        match expr {
            oxc_ast_types::MemberExpression::ComputedMemberExpression(computed) => {
                self.visit_expression(&computed.object);
                self.visit_expression(&computed.expression);
            }
            oxc_ast_types::MemberExpression::StaticMemberExpression(static_expr) => {
                self.has_identifier_references = true;
                self.visit_expression(&static_expr.object);
            }
            oxc_ast_types::MemberExpression::PrivateFieldExpression(private) => {
                self.has_identifier_references = true;
                self.visit_expression(&private.object);
            }
        }
    }

    fn visit_program(&mut self, node: &oxc_ast_types::Program<'_>) {
        self.scoped_program(node);
    }

    fn visit_arrow_function_expression(
        &mut self,
        node: &oxc_ast_types::ArrowFunctionExpression<'_>,
    ) {
        self.scoped_arrow(node);
    }

    fn visit_function_body(&mut self, node: &oxc_ast_types::FunctionBody<'_>) {
        self.scoped_function_body(node);
    }

    fn visit_block_statement(&mut self, node: &oxc_ast_types::BlockStatement<'_>) {
        self.scoped_block(node);
    }

    fn visit_catch_clause(&mut self, node: &oxc_ast_types::CatchClause<'_>) {
        self.scoped_catch(node);
    }

    fn visit_for_statement(&mut self, node: &oxc_ast_types::ForStatement<'_>) {
        self.scoped_for(node);
    }

    fn visit_for_in_statement(&mut self, node: &oxc_ast_types::ForInStatement<'_>) {
        self.scoped_for_in(node);
    }

    fn visit_for_of_statement(&mut self, node: &oxc_ast_types::ForOfStatement<'_>) {
        self.scoped_for_of(node);
    }

    fn visit_switch_statement(&mut self, node: &oxc_ast_types::SwitchStatement<'_>) {
        self.scoped_switch(node);
    }

    fn visit_class(&mut self, node: &oxc_ast_types::Class<'_>) {
        self.scoped_class(node);
    }

    fn visit_static_block(&mut self, node: &oxc_ast_types::StaticBlock<'_>) {
        self.scoped_static_block(node);
    }

    fn visit_function(&mut self, function: &oxc_ast_types::Function<'_>, flags: ScopeFlags) {
        self.scoped_function(function, flags);
    }

    fn visit_assignment_target(&mut self, target: &oxc_ast_types::AssignmentTarget<'_>) {
        self.collect_assignment_targets(target);
        walk_assignment_target(self, target);
    }

    fn visit_assignment_expression(&mut self, expr: &oxc_ast_types::AssignmentExpression<'_>) {
        walk_assignment_expression(self, expr);
        self.guard_setup_assignment(expr);
    }

    fn visit_update_expression(&mut self, expr: &oxc_ast_types::UpdateExpression<'_>) {
        self.collect_simple_assignment_targets(&expr.argument);
        walk_update_expression(self, expr);
        self.guard_setup_update(expr);
    }

    fn visit_assignment_target_property_identifier(
        &mut self,
        property: &oxc_ast_types::AssignmentTargetPropertyIdentifier<'_>,
    ) {
        let ident = &property.binding;
        let name = ident.name.as_str();
        let start = self.at(ident.span.start);
        let suffixes = self.suffix_rewrites.len();
        self.visit_identifier_reference(ident);
        if let Some((_, prefix)) = self
            .rewrites
            .iter_mut()
            .find(|(position, text)| *position == start && !text.is_empty())
        {
            prefix.reserve(name.len() + 2);
            prefix.insert_str(0, ": ");
            prefix.insert_str(0, name);
        } else if self.suffix_rewrites.len() != suffixes {
            let mut expanded = String::from(name);
            expanded.push_str(": ");
            self.rewrites.push((start, expanded));
        }
        if let Some(init) = &property.init {
            self.visit_expression(init);
        }
    }

    fn visit_object_property(&mut self, prop: &oxc_ast_types::ObjectProperty<'_>) {
        if prop.shorthand
            && let oxc_ast_types::PropertyKey::StaticIdentifier(ident) = &prop.key
        {
            self.has_identifier_references = true;
            let name = ident.name.as_str();
            // Destructured `v-for` / slot aliases live in `slot_params`, not
            // the transform-scope string. Expanding them and then stripping
            // `_ctx.` leaves `{ id: id }` where the shipped lane kept `{ id }`.
            if self.is_local(name)
                || is_global_allowed(name)
                || is_generated_filter_helper(name)
                || self.scope.is_slot_param(name)
                || self.scope.is_in_transform_scope(name)
            {
                return;
            }
            let prefix = self.scope.identifier_prefix(name);
            let is_ref = self.scope.is_ref_binding(name);
            let needs_unref = self.scope.needs_unref(name);
            // Inline mode reads a ref through `.value` and a `let` through
            // `_unref(…)` with no prefix at all, so the shorthand still has
            // to expand: `{ n }` becomes `{ n: n.value }`, never `{ n.value }`.
            if prefix.is_some_and(|prefix| !prefix.is_empty()) || is_ref || needs_unref {
                let prefix = prefix.unwrap_or("");
                let (value_prefix, value_suffix) = if needs_unref && prefix.is_empty() {
                    ("_unref(", ")")
                } else if is_ref {
                    ("", ".value")
                } else {
                    ("", "")
                };
                let mut suffix = String::with_capacity(
                    2 + value_prefix.len() + prefix.len() + name.len() + value_suffix.len(),
                );
                suffix.push_str(": ");
                suffix.push_str(value_prefix);
                if !needs_unref {
                    suffix.push_str(prefix);
                }
                suffix.push_str(name);
                suffix.push_str(value_suffix);
                self.suffix_rewrites.push((self.at(ident.span.end), suffix));
                if needs_unref {
                    self.used_unref = true;
                }
                return;
            }
        }
        walk_object_property(self, prop);
    }
}

impl<'ast> ExpressionScope<'ast> for IdentifierCollector<'_, '_> {
    fn push_scope(&mut self) {
        self.local_scopes.push(StdVec::new());
    }
    fn pop_scope(&mut self) {
        self.local_scopes.pop();
    }
    fn add_local(&mut self, name: &str) {
        // An expression binding always pushes its scope first.
        if let Some(scope) = self.local_scopes.last_mut() {
            scope.push(String::from(name));
        }
    }
}
