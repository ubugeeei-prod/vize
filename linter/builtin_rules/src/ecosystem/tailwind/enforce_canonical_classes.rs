//! ecosystem/tailwind-enforce-canonical-classes
//!
//! Report a class that Tailwind spells differently, such as `p-[16px]` where
//! the theme has `p-4`, or `!p-2` where Tailwind v4 writes `p-2!`, with a fix
//! that writes Tailwind's own spelling. The spelling comes from Tailwind's
//! `canonicalizeCandidates` for the project's Tailwind v4 CSS entry
//! (`linter.tailwind.entry`), so it follows the project's theme. A rem value
//! is read as 16px.
//!
//! Tailwind builds its canonical tables once per entry, which takes about two
//! seconds; every later file reuses them.
//!
//! ## Examples
//!
//! ### Invalid
//! ```vue
//! <template>
//!   <div class="flex p-[16px]">Tailwind</div>
//! </template>
//! ```
//!
//! ### Valid
//! ```vue
//! <template>
//!   <div class="flex p-4">Tailwind</div>
//! </template>
//! ```

use super::document;
use super::settings::TailwindConfig;
use vize_ast::RootNode;
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::{Fix, LintDiagnostic, Severity, TextEdit};
use vize_linter_rule::ir::TemplateSyntax;
use vize_linter_rule::markup::{MarkupContext, MarkupDocument, MarkupRule, MarkupTraversal};
use vize_linter_rule::rule::{Rule, RuleCategory, RuleHooks, RuleMeta};
use vize_shared_lib::cstr;

pub(super) static META: RuleMeta = RuleMeta {
    name: "ecosystem/tailwind-enforce-canonical-classes",
    description: "Enforce Tailwind CSS's canonical spelling of classes",
    category: RuleCategory::Ecosystem,
    fixable: true,
    default_severity: Severity::Warning,
};

const HELP: &str = "Tailwind generates the same CSS for its canonical spelling. One spelling per class keeps class lists consistent and easy to search.";

/// Implements the `ecosystem/tailwind-enforce-canonical-classes` lint rule.
#[derive(Default)]
pub struct TailwindEnforceCanonicalClasses {
    config: TailwindConfig,
}

impl TailwindEnforceCanonicalClasses {
    pub(super) fn configured(config: TailwindConfig) -> Self {
        Self { config }
    }

    fn check(&self, ctx: &mut LintContext<'_>, document: &MarkupDocument<'_>) {
        if !document.is_template() {
            return;
        }
        let source = ctx.source;
        let lists = document::class_lists(source, document, &self.config);
        let Some(facts) = document::facts(ctx, &self.config, &lists, true) else {
            return;
        };
        for list in &lists {
            for (start, class) in list.complete_classes() {
                let Some(canonical) = facts
                    .get(class)
                    .and_then(|facts| facts.canonical.as_deref())
                    .filter(|canonical| *canonical != class && !canonical.is_empty())
                else {
                    continue;
                };
                let range = list.range(start, start + class.len());
                let mut diagnostic = LintDiagnostic::warn(
                    ctx.current_rule,
                    cstr!("`{class}` is written `{canonical}` in Tailwind CSS"),
                    range.start,
                    range.end,
                )
                .with_fix(Fix::new(
                    cstr!("Write `{canonical}`"),
                    TextEdit::replace(range.start, range.end, canonical),
                ));
                if let Some(help) = ctx.help_level().process(HELP) {
                    diagnostic = diagnostic.with_help(help);
                }
                ctx.report(diagnostic);
            }
        }
    }
}

impl MarkupRule for TailwindEnforceCanonicalClasses {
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

impl Rule for TailwindEnforceCanonicalClasses {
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
