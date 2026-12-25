//! `vue/no-restricted-v-on`.

use vize_ast::RootNode;
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::Severity;
use vize_linter_rule::ir::TemplateSyntax;
use vize_linter_rule::markup::lint_listeners::LintListener;
use vize_linter_rule::markup::{MarkupContext, MarkupDocument, MarkupRule, MarkupTraversal};
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};
use vize_shared_lib::config::{RestrictedVOn, RestrictedVOnSpec};
use vize_shared_lib::{String, cstr};

use super::report_template;

static META: RuleMeta = RuleMeta {
    name: "vue/no-restricted-v-on",
    description: "disallow specific argument in `v-on`",
    category: RuleCategory::Recommended,
    fixable: false,
    default_severity: Severity::Warning,
};

/// `vue/no-restricted-v-on`.
#[derive(Default)]
pub struct NoRestrictedVOn {
    /// In authored order. The first restriction a listener meets reports it.
    restrictions: Vec<RestrictedVOnSpec>,
}

impl NoRestrictedVOn {
    /// Build the rule from `linter.ruleOptions["vue/no-restricted-v-on"]`.
    pub fn from_options(options: &RestrictedVOn) -> Self {
        Self {
            restrictions: options
                .restrictions()
                .into_iter()
                .filter(|restriction| !restriction.argument.is_empty())
                // eslint-plugin-vue reads an empty message as no message.
                .map(|restriction| RestrictedVOnSpec {
                    message: restriction.message.filter(|message| !message.is_empty()),
                    ..restriction
                })
                .collect(),
        }
    }
}

/// Whether `restriction` covers the listener `name` on `element`: the same
/// event, on the named element if one is named, carrying every listed modifier.
fn covers(restriction: &RestrictedVOnSpec, listener: &LintListener<'_>) -> bool {
    restriction.argument.as_str() == listener.name
        && restriction
            .element
            .as_ref()
            .is_none_or(|tag| tag.as_str() == listener.tag())
        && restriction
            .modifiers
            .iter()
            .all(|wanted| listener.has_modifier(wanted))
}

/// The message of a restriction that carries none: the event with the
/// restricted modifiers, and the element when the restriction names one.
fn default_message(restriction: &RestrictedVOnSpec, name: &str) -> String {
    let mut listener = cstr!("@{name}");
    for modifier in &restriction.modifiers {
        listener.push('.');
        listener.push_str(modifier);
    }
    match &restriction.element {
        Some(tag) => cstr!("Using `{listener}` is not allowed on this <{tag}>."),
        None => cstr!("Using `{listener}` is not allowed on this element."),
    }
}

impl Rule for NoRestrictedVOn {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn run_on_template<'a>(&self, ctx: &mut LintContext<'a>, root: &RootNode<'a>) {
        self.check_document(ctx, &MarkupDocument::new(root, TemplateSyntax::Vue));
    }

    fn as_markup_rule(&self) -> Option<&dyn MarkupRule> {
        // An empty instance retains its original legacy partition. It cannot
        // request source syntax or add a default markup batch entry.
        (!self.restrictions.is_empty()).then_some(self)
    }

    fn jsx_needs_lowering(&self) -> bool {
        true
    }
}

impl NoRestrictedVOn {
    fn check_document(&self, ctx: &mut LintContext<'_>, document: &MarkupDocument<'_>) {
        if self.restrictions.is_empty() || !ctx.is_rule_enabled(META.name) {
            return;
        }
        if !document.ensure_original_listener_syntax(ctx) {
            return;
        }
        let mut findings = Vec::new();
        document.walk_lint_listeners(&mut |listener| {
            let Some(restriction) = self
                .restrictions
                .iter()
                .find(|restriction| covers(restriction, &listener))
            else {
                return;
            };
            findings.push((
                match &restriction.message {
                    Some(message) => message.clone(),
                    None => default_message(restriction, listener.name),
                },
                listener.range.start,
                listener.range.end,
            ));
        });
        report_template(ctx, META.name, findings);
    }
}

impl MarkupRule for NoRestrictedVOn {
    fn name(&self) -> &'static str {
        META.name
    }

    fn requires_original_listener_syntax(&self) -> bool {
        !self.restrictions.is_empty()
    }

    fn traversal(&self) -> MarkupTraversal {
        MarkupTraversal::Document
    }

    fn retains_original_jsx_template_phase(&self) -> bool {
        true
    }

    fn enter_document(&self, ctx: &mut MarkupContext<'_, '_>, document: &MarkupDocument) {
        self.check_document(ctx.lint(), document);
    }
}
