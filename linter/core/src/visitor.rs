//! AST visitor for lint rule execution.
//!
//! High-performance visitor with minimal allocations.

use crate::registry::IndexedRulePlans;
use std::borrow::Cow;
use vize_ast::{ElementNode, PropNode, TemplateChildNode};
use vize_linter_rule::context::{
    CallbackSite, ElementContext, LintContext, TemplateCommentDirectives,
};
use vize_linter_rule::rule::{Rule, RuleHooks};
use vize_shared_lib::{CompactString, profile};

pub use vize_linter_rule::visitor_scope::{
    has_free_reference, has_free_reference_retained, parse_slot_scope_variables,
    parse_v_for_variables,
};

mod branches;
mod dispatch;
mod root;

#[derive(Clone, Copy)]
pub(super) enum RuleSelection<'rules> {
    All,
    Mask(&'rules [bool]),
    Indices(&'rules [usize]),
}

/// Visit the AST and run all rules
pub struct LintVisitor<'a, 'ctx, 'rules> {
    ctx: &'ctx mut LintContext<'a>,
    rules: &'rules [Box<dyn Rule>],
    rule_names: &'rules [&'static str],
    run_exit_element_rules: bool,
    /// Rule ranks to dispatch. The SFC split stores its smaller legacy side as
    /// compact ranks so every callback skips facade rules without scanning the
    /// full registry. JSX retains its existing boolean partition.
    selection: RuleSelection<'rules>,
    /// Callback masks keyed by registry rank for the legacy subset.
    indexed_plans: Cow<'rules, IndexedRulePlans>,
    track_aria_hidden_inert: bool,
    /// Record `v-for` and `v-slot` scopes for rules with `RuleHooks::SCOPES`.
    track_scopes: bool,
    template_directives: Option<&'ctx TemplateCommentDirectives<'ctx, 'a>>,
}

impl<'a, 'ctx, 'rules> LintVisitor<'a, 'ctx, 'rules> {
    /// Create a new visitor
    #[inline]
    pub fn new(
        ctx: &'ctx mut LintContext<'a>,
        rules: &'rules [Box<dyn Rule>],
        rule_names: &'rules [&'static str],
        run_exit_element_rules: bool,
    ) -> Self {
        let track_scopes = Self::any_scope_rule(ctx, rules, rule_names, RuleSelection::All);
        Self {
            ctx,
            rules,
            rule_names,
            run_exit_element_rules,
            selection: RuleSelection::All,
            indexed_plans: Cow::Owned(IndexedRulePlans::default()),
            track_aria_hidden_inert: rule_names.contains(&"a11y/no-aria-hidden-on-focusable"),
            track_scopes,
            template_directives: None,
        }
    }

    /// Create a visitor that dispatches only the rules whose `keep_mask` entry
    /// is `true`. The mask must be the same length as `rules`.
    ///
    /// The JSX/TSX lint path uses this for its fallback lowering pass: rules
    /// that already ran over the zero-cost markup IR are masked out here so a
    /// migrated rule produces exactly one diagnostic, not one per backend.
    #[inline]
    pub fn with_rule_filter(
        ctx: &'ctx mut LintContext<'a>,
        rules: &'rules [Box<dyn Rule>],
        rule_names: &'rules [&'static str],
        run_exit_element_rules: bool,
        keep_mask: &'rules [bool],
    ) -> Self {
        let track_scopes =
            Self::any_scope_rule(ctx, rules, rule_names, RuleSelection::Mask(keep_mask));
        Self {
            ctx,
            rules,
            rule_names,
            run_exit_element_rules,
            selection: RuleSelection::Mask(keep_mask),
            indexed_plans: Cow::Owned(IndexedRulePlans::default()),
            track_aria_hidden_inert: rule_names.iter().enumerate().any(|(index, name)| {
                *name == "a11y/no-aria-hidden-on-focusable"
                    && Self::rule_active(RuleSelection::Mask(keep_mask), index)
            }),
            track_scopes,
            template_directives: None,
        }
    }

    /// Create a visitor over an ordered subset of registry ranks.
    #[inline]
    pub(crate) fn with_rule_indices(
        ctx: &'ctx mut LintContext<'a>,
        rules: &'rules [Box<dyn Rule>],
        rule_names: &'rules [&'static str],
        run_exit_element_rules: bool,
        indices: &'rules [usize],
    ) -> Self {
        let indexed_plans = IndexedRulePlans::new(rules, indices);
        let track_scopes = indexed_plans.scopes
            && Self::any_scope_rule(ctx, rules, rule_names, RuleSelection::Indices(indices));
        Self {
            ctx,
            rules,
            rule_names,
            run_exit_element_rules,
            selection: RuleSelection::Indices(indices),
            track_aria_hidden_inert: indices
                .iter()
                .any(|&index| rule_names.get(index) == Some(&"a11y/no-aria-hidden-on-focusable")),
            track_scopes,
            indexed_plans: Cow::Owned(indexed_plans),
            template_directives: None,
        }
    }

    /// Create a visitor over a registry-owned subset and its cached masks.
    #[inline]
    pub(crate) fn with_rule_plan(
        ctx: &'ctx mut LintContext<'a>,
        rules: &'rules [Box<dyn Rule>],
        rule_names: &'rules [&'static str],
        run_exit_element_rules: bool,
        indices: &'rules [usize],
        indexed_plans: &'rules IndexedRulePlans,
    ) -> Self {
        Self {
            ctx,
            rules,
            rule_names,
            run_exit_element_rules,
            selection: RuleSelection::Indices(indices),
            indexed_plans: Cow::Borrowed(indexed_plans),
            track_aria_hidden_inert: indices
                .iter()
                .any(|&index| rule_names.get(index) == Some(&"a11y/no-aria-hidden-on-focusable")),
            track_scopes: indexed_plans.scopes,
            template_directives: None,
        }
    }

    /// Replay the L1 comment directives the caller prescanned at their
    /// comment visits. Without them comments have no lint effect.
    pub(crate) fn with_template_directives(
        mut self,
        directives: &'ctx TemplateCommentDirectives<'ctx, 'a>,
    ) -> Self {
        self.template_directives = Some(directives);
        self
    }

    /// Whether an active rule that the configuration keeps on needs scopes.
    #[inline]
    fn any_scope_rule(
        ctx: &LintContext<'_>,
        rules: &[Box<dyn Rule>],
        rule_names: &[&'static str],
        selection: RuleSelection<'_>,
    ) -> bool {
        rules.iter().enumerate().any(|(index, rule)| {
            rule.template_hooks().contains(RuleHooks::SCOPES)
                && Self::rule_active(selection, index)
                && rule_names
                    .get(index)
                    .is_some_and(|name| ctx.is_rule_enabled(name))
        })
    }

    /// Whether the rule at `index` is active under `selection`.
    #[inline]
    fn rule_active(selection: RuleSelection<'_>, index: usize) -> bool {
        match selection {
            RuleSelection::All => true,
            RuleSelection::Mask(mask) => mask.get(index).copied().unwrap_or(false),
            RuleSelection::Indices(indices) => indices.binary_search(&index).is_ok(),
        }
    }

    #[inline]
    fn visit_child(&mut self, node: &TemplateChildNode<'a>) {
        vize_shared_lib::recursion::ensure_sufficient_stack(|| self.visit_child_inner(node));
    }

    fn visit_child_inner(&mut self, node: &TemplateChildNode<'a>) {
        match node {
            TemplateChildNode::Element(el) => {
                self.visit_element(el);
            }
            TemplateChildNode::Interpolation(interp) => {
                // Coalesce all interpolation rule callbacks into one span for
                // the same reason as template-level checks: callback dispatch is
                // hot and individual rule spans add measurable overhead.
                let selection = self.selection;
                profile!("patina.rules.check_interpolation", {
                    Self::callback_rules(
                        self.ctx,
                        self.rules,
                        self.rule_names,
                        selection,
                        &self.indexed_plans.interpolation,
                        CallbackSite::Interpolation(interp.loc.span.start),
                        |_, rule, ctx| rule.check_interpolation(ctx, interp),
                    );
                });
            }
            TemplateChildNode::If(if_node) => {
                self.visit_if(if_node);
            }
            TemplateChildNode::For(for_node) => {
                self.visit_for(for_node);
            }
            TemplateChildNode::Comment(comment) => {
                if let Some(directives) = self.template_directives {
                    directives.replay_comment(self.ctx, comment.loc.span.start);
                }
            }
            TemplateChildNode::Text(text) => {
                self.ctx
                    .record_callback_site(CallbackSite::Text(text.loc.span.start));
            }
            _ => {}
        }
    }

    fn visit_element(&mut self, el: &ElementNode<'a>) {
        // Derive the element's cheap facts in one property pass. They used to
        // rescan the opening tag independently before every callback batch.
        let (mut has_v_for, mut has_v_if, mut has_v_slot, mut vue_is_component) =
            (false, false, false, false);
        for prop in el.props.iter() {
            match prop {
                PropNode::Directive(directive) => match directive.name {
                    "for" => has_v_for = true,
                    "if" | "else-if" => has_v_if = true,
                    "slot" => has_v_slot = true,
                    _ => {}
                },
                PropNode::Attribute(attribute) => {
                    vue_is_component |= attribute.name.eq_ignore_ascii_case("is")
                        && attribute
                            .value
                            .as_ref()
                            .is_some_and(|value| value.content.starts_with("vue:"));
                }
            }
        }

        // Extract scope variables (only allocates if directives exist).
        let mut v_for_vars = if has_v_for {
            self.extract_v_for_vars(el)
        } else {
            Vec::new()
        };
        if has_v_slot {
            v_for_vars.extend(self.extract_slot_scope_vars(el));
        }

        // Build element context with CompactString tag (efficient for small strings)
        let elem_ctx = ElementContext {
            tag: CompactString::from(el.tag),
            has_v_for,
            has_v_if,
            v_for_vars,
            vue_is_component,
        };

        self.ctx.push_element(elem_ctx);
        let scopes_tracked = self.track_scopes && (has_v_for || has_v_slot);
        if scopes_tracked {
            self.enter_template_scopes(el);
        }
        let previous_inert = self.ctx.aria_hidden_inert;
        if self.track_aria_hidden_inert {
            let element = vize_linter_rule::markup::MarkupElement::new(el);
            let static_inert = vize_linter_rule::a11y_markup::has_static_inert(&element);
            self.ctx.aria_hidden_inert = static_inert
                || (previous_inert
                    && !vize_linter_rule::a11y_markup::blocks_inert_inheritance(&element));
        }

        // Enter element - run rules. Element/directive/exit/branch callbacks
        // follow the same coalesced-span pattern as root/interpolation checks:
        // one guard around the rule batch, not one guard per rule.
        let selection = self.selection;
        profile!("patina.rules.enter_element", {
            Self::callback_rules(
                self.ctx,
                self.rules,
                self.rule_names,
                selection,
                &self.indexed_plans.element,
                CallbackSite::Element(el.loc.span.start),
                |_, rule, ctx| rule.enter_element(ctx, el),
            );
        });

        self.ctx
            .record_callback_site(CallbackSite::Attributes(el.loc.span.start));
        // Check directives
        for prop in el.props.iter() {
            if let PropNode::Directive(dir) = prop {
                profile!("patina.rules.check_directive", {
                    Self::callback_rules(
                        self.ctx,
                        self.rules,
                        self.rule_names,
                        selection,
                        &self.indexed_plans.directive,
                        CallbackSite::Directive(el.loc.span.start, dir.loc.span.start),
                        |_, rule, ctx| rule.check_directive(ctx, el, dir),
                    );
                });
            }
        }

        // Visit children
        for child in el.children.iter() {
            self.visit_child(child);
        }

        if self.run_exit_element_rules {
            // Exit element - run rules
            profile!("patina.rules.exit_element", {
                Self::callback_rules(
                    self.ctx,
                    self.rules,
                    self.rule_names,
                    selection,
                    &self.indexed_plans.exit,
                    CallbackSite::ExitElement(el.loc.span.start),
                    |_, rule, ctx| rule.exit_element(ctx, el),
                );
            });
        }

        if scopes_tracked {
            self.exit_template_scopes();
        }
        self.ctx.pop_element();
        self.ctx.aria_hidden_inert = previous_inert;
    }
}
