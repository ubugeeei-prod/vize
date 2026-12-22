//! Original branch callbacks and child traversal.

use super::{LintVisitor, parse_slot_scope_variables, parse_v_for_variables};
use crate::context::CallbackSite;
use vize_l0::{CompactString, profile};
use vize_relief::{ElementNode, PropNode};

impl<'a, 'ctx, 'rules> LintVisitor<'a, 'ctx, 'rules> {
    #[inline]
    pub(super) fn visit_if(&mut self, if_node: &vize_relief::IfNode<'a>) {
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
    pub(super) fn visit_for(&mut self, for_node: &vize_relief::ForNode<'a>) {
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

    #[inline]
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
}

/// Byte range of the first `name` directive's value.
pub(super) fn directive_value_range(el: &ElementNode<'_>, name: &str) -> Option<(u32, u32)> {
    el.props.iter().find_map(|prop| match prop {
        PropNode::Directive(directive) if directive.name == name => {
            let span = directive.exp.as_ref()?.loc().span;
            Some((span.start, span.end))
        }
        _ => None,
    })
}
