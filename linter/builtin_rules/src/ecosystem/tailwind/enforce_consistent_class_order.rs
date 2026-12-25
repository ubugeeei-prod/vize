//! ecosystem/tailwind-enforce-consistent-class-order
//!
//! Report a class list that is not in Tailwind's order, with a fix that
//! sorts it. The order is Tailwind's own `getClassOrder` for the project's
//! Tailwind v4 CSS entry (`linter.tailwind.entry`), sorted the way
//! prettier-plugin-tailwindcss sorts: classes Tailwind does not know first,
//! then Tailwind's order, ties in authored order. A formatter that uses the
//! plugin and this rule therefore agree.
//!
//! The fix moves classes between their slots and keeps the authored
//! whitespace. A class glued to an interpolation stays where it is.
//!
//! ## Examples
//!
//! ### Invalid
//! ```vue
//! <template>
//!   <div class="text-sm p-4 flex">Tailwind</div>
//! </template>
//! ```
//!
//! ### Valid
//! ```vue
//! <template>
//!   <div class="flex p-4 text-sm">Tailwind</div>
//! </template>
//! ```

use super::class_lists::ClassList;
use super::document;
use super::settings::TailwindConfig;
use vize_ast::RootNode;
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::{Fix, LintDiagnostic, Severity, TextEdit};
use vize_linter_rule::ir::TemplateSyntax;
use vize_linter_rule::markup::{MarkupContext, MarkupDocument, MarkupRule, MarkupTraversal};
use vize_linter_rule::rule::{Rule, RuleCategory, RuleHooks, RuleMeta};
use vize_shared_lib::String;

pub(super) static META: RuleMeta = RuleMeta {
    name: "ecosystem/tailwind-enforce-consistent-class-order",
    description: "Enforce Tailwind CSS's own order of classes",
    category: RuleCategory::Ecosystem,
    fixable: true,
    default_severity: Severity::Warning,
};

const HELP: &str = "Tailwind's order matches prettier-plugin-tailwindcss, so lint and the formatter agree and related classes stay together.";

/// Implements the `ecosystem/tailwind-enforce-consistent-class-order` lint rule.
#[derive(Default)]
pub struct TailwindEnforceConsistentClassOrder {
    config: TailwindConfig,
}

impl TailwindEnforceConsistentClassOrder {
    pub(super) fn configured(config: TailwindConfig) -> Self {
        Self { config }
    }

    fn check(&self, ctx: &mut LintContext<'_>, document: &MarkupDocument<'_>) {
        if !document.is_template() {
            return;
        }
        let source = ctx.source;
        let lists = document::class_lists(source, document, &self.config);
        let mut slotted = Vec::new();
        for list in &lists {
            let slots = list.complete_classes().collect::<Vec<_>>();
            if slots.len() > 1 {
                slotted.push((list, slots));
            }
        }
        let Some((list, Some(&(start, class)))) =
            slotted.first().map(|(list, slots)| (list, slots.first()))
        else {
            return;
        };
        let anchor = list.range(start, start + class.len());
        let classes = slotted
            .iter()
            .map(|(_, slots)| slots.iter().map(|&(_, class)| class).collect::<Vec<_>>())
            .collect::<Vec<_>>();
        let Some(sorted) = document::sorted(ctx, &self.config, &classes, anchor) else {
            return;
        };
        for ((list, slots), sorted) in slotted.iter().zip(&sorted) {
            let in_order = sorted.len() == slots.len()
                && slots
                    .iter()
                    .zip(sorted)
                    .all(|((_, class), sorted)| class == sorted);
            if !in_order && sorted.len() == slots.len() {
                report(ctx, list, slots, sorted);
            }
        }
    }
}

/// Report the list's sorted span; the fix writes each sorted class into the
/// authored slots, keeping the whitespace between them.
fn report(
    ctx: &mut LintContext<'_>,
    list: &ClassList<'_>,
    slots: &[(usize, &str)],
    sorted: &[String],
) {
    let (Some(&(first, _)), Some(&(last, last_class))) = (slots.first(), slots.last()) else {
        return;
    };
    let mut text = String::default();
    for (index, class) in sorted.iter().enumerate() {
        text.push_str(class);
        if let (Some(&(start, slot)), Some(&(next, _))) = (slots.get(index), slots.get(index + 1)) {
            text.push_str(list.text.get(start + slot.len()..next).unwrap_or(" "));
        }
    }
    let range = list.range(first, last + last_class.len());
    let mut diagnostic = LintDiagnostic::warn(
        ctx.current_rule,
        "Tailwind CSS classes are not in Tailwind's order",
        range.start,
        range.end,
    )
    .with_fix(Fix::new(
        "Sort the classes in Tailwind's order",
        TextEdit::replace(range.start, range.end, text),
    ));
    if let Some(help) = ctx.help_level().process(HELP) {
        diagnostic = diagnostic.with_help(help);
    }
    ctx.report(diagnostic);
}

impl MarkupRule for TailwindEnforceConsistentClassOrder {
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

impl Rule for TailwindEnforceConsistentClassOrder {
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
