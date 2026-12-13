//! ecosystem/tailwind-no-restricted-classes
//!
//! Report class tokens matching project patterns, including variant prefixes.
//! Patterns use Rust regular expressions. Use anchors for an exact match.
//!
//! ## Examples
//!
//! ### Invalid
//! ```vue
//! <template>
//!   <div class="flex text-red-500">Notice</div>
//! </template>
//! ```
//!
//! ### Valid
//! ```vue
//! <template>
//!   <div class="flex text-current">Notice</div>
//! </template>
//! ```

use super::document;
use super::settings::TailwindConfig;
use crate::context::LintContext;
use crate::diagnostic::{LintDiagnostic, Severity};
use crate::ir::TemplateSyntax;
use crate::markup::{MarkupContext, MarkupDocument, MarkupRule, MarkupTraversal};
use crate::rule::{Rule, RuleCategory, RuleHooks, RuleMeta};
use regex::Regex;
use vize_l0::{String, cstr};
use vize_relief::RootNode;

pub(super) static META: RuleMeta = RuleMeta {
    name: "ecosystem/tailwind-no-restricted-classes",
    description: "Disallow Tailwind CSS classes matching configured patterns",
    category: RuleCategory::Ecosystem,
    fixable: false,
    default_severity: Severity::Warning,
};

/// Implements the opt-in class restriction rule.
#[derive(Default)]
pub struct TailwindNoRestrictedClasses {
    config: TailwindConfig,
    patterns: Vec<(Regex, Option<String>)>,
}

impl TailwindNoRestrictedClasses {
    pub(super) fn configured(
        config: TailwindConfig,
        restrictions: &[vize_l0::config::TailwindRestriction],
    ) -> Self {
        let patterns = restrictions
            .iter()
            .filter_map(|item| {
                let pattern = Regex::new(&item.pattern).ok()?;
                Some((pattern, item.message.clone()))
            })
            .collect();
        Self { config, patterns }
    }

    fn check(&self, ctx: &mut LintContext<'_>, document: &MarkupDocument<'_>) {
        if self.patterns.is_empty() || !document.is_template() {
            return;
        }
        for list in document::class_lists(ctx.source, document, &self.config) {
            for (start, class) in list.complete_classes() {
                let Some((_, message)) = self
                    .patterns
                    .iter()
                    .find(|(pattern, _)| pattern.is_match(class))
                else {
                    continue;
                };
                let range = list.range(start, start + class.len());
                let mut diagnostic = LintDiagnostic::warn(
                    ctx.current_rule,
                    cstr!("Restricted Tailwind CSS class `{class}`"),
                    range.start,
                    range.end,
                );
                if let Some(message) = message
                    && let Some(help) = ctx.help_level().process(&message.replace("$0", class))
                {
                    diagnostic = diagnostic.with_help(help);
                }
                ctx.report(diagnostic);
            }
        }
    }
}

impl MarkupRule for TailwindNoRestrictedClasses {
    fn name(&self) -> &'static str {
        META.name
    }

    fn traversal(&self) -> MarkupTraversal {
        MarkupTraversal::Document
    }

    fn enter_document(&self, ctx: &mut MarkupContext<'_, '_>, document: &MarkupDocument) {
        self.check(ctx.lint(), document);
    }
}

impl Rule for TailwindNoRestrictedClasses {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn template_hooks(&self) -> RuleHooks {
        RuleHooks::TEMPLATE
    }

    fn as_markup_rule(&self) -> Option<&dyn MarkupRule> {
        Some(self)
    }

    fn run_on_template<'a>(&self, ctx: &mut LintContext<'a>, root: &RootNode<'a>) {
        self.check(ctx, &MarkupDocument::new(root, TemplateSyntax::Vue));
    }
}

#[cfg(test)]
mod tests;
