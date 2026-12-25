//! Original branch callbacks and child traversal.

use super::{LintVisitor, parse_slot_scope_variables, parse_v_for_variables};
use vize_ast::{ElementNode, PropNode};
use vize_linter_rule::context::{CallbackSite, TemplateScope};
use vize_shared_lib::{CompactString, profile};

impl<'a, 'ctx, 'rules> LintVisitor<'a, 'ctx, 'rules> {
    #[inline]
    pub(super) fn visit_if(&mut self, if_node: &vize_ast::IfNode<'a>) {
        // Run if checks
        let selection = self.selection;
        profile!("patina.rules.check_if", {
            Self::callback_rules(
                self.ctx,
                self.rules,
                self.rule_names,
                selection,
                &self.indexed_plans.if_node,
                CallbackSite::Conditional(if_node.loc.span.start),
                |_, rule, ctx| rule.check_if(ctx, if_node),
            );
        });

        // Visit branches
        for branch in if_node.branches.iter() {
            for child in branch.children.iter() {
                self.visit_child(child);
            }
        }
    }

    #[inline]
    pub(super) fn visit_for(&mut self, for_node: &vize_ast::ForNode<'a>) {
        // Run for checks
        let selection = self.selection;
        profile!("patina.rules.check_for", {
            Self::callback_rules(
                self.ctx,
                self.rules,
                self.rule_names,
                selection,
                &self.indexed_plans.for_node,
                CallbackSite::List(for_node.loc.span.start),
                |_, rule, ctx| rule.check_for(ctx, for_node),
            );
        });

        // Visit children
        for child in for_node.children.iter() {
            self.visit_child(child);
        }
    }
    /// Extract variable names from v-for directive on an element
    #[inline]
    pub(super) fn extract_v_for_vars(&self, el: &ElementNode<'a>) -> Vec<CompactString> {
        for prop in el.props.iter() {
            if let PropNode::Directive(dir) = prop
                && dir.name == "for"
                && let Some(exp) = &dir.exp
            {
                return parse_v_for_variables(exp);
            }
        }
        Vec::new()
    }

    #[inline(always)]
    pub(super) fn extract_slot_scope_vars(&self, el: &ElementNode<'a>) -> Vec<CompactString> {
        for prop in el.props.iter() {
            if let PropNode::Directive(dir) = prop
                && dir.name == "slot"
                && let Some(exp) = &dir.exp
            {
                return parse_slot_scope_variables(exp);
            }
        }
        Vec::new()
    }

    /// Record the scopes `el` opens. Its `v-for` encloses its `v-slot`.
    #[cold]
    #[inline(never)]
    pub(super) fn enter_template_scopes(&mut self, el: &ElementNode<'a>) {
        let depth = self.ctx.element_stack.len();
        for (kind, directive, names) in [
            ("v-for", "for", self.extract_v_for_vars(el)),
            ("v-slot", "slot", self.extract_slot_scope_vars(el)),
        ] {
            let value = el.props.iter().find_map(|prop| match prop {
                PropNode::Directive(dir) if dir.name == directive => dir.exp.as_ref(),
                _ => None,
            });
            if let Some(value) = value {
                let span = value.loc().span;
                self.ctx.template_scopes.push(TemplateScope {
                    kind,
                    range: (span.start, span.end),
                    names,
                    depth,
                });
            }
        }
    }

    /// Drop the scopes the current element opened.
    #[cold]
    #[inline(never)]
    pub(super) fn exit_template_scopes(&mut self) {
        let depth = self.ctx.element_stack.len();
        self.ctx.template_scopes.retain(|scope| scope.depth < depth);
    }
}
