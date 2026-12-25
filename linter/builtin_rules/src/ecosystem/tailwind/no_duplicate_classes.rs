//! ecosystem/tailwind-no-duplicate-classes
//!
//! Report a class written twice in one class list, on the repeated class,
//! with a fix that removes it. Class lists are read from `class`, `:class`
//! (strings, template literals, object keys, arrays and branches) and the
//! string arguments of class helper calls such as `cn()`, `clsx()` and
//! `cva()`.
//!
//! The check matches `html/no-duplicate-class` inside one list and adds the
//! exact position, the fix and helper calls. A part of a class glued to an
//! interpolation, such as `text-` in `` `text-${size}` ``, is not compared.
//!
//! ## Examples
//!
//! ### Invalid
//! ```vue
//! <template>
//!   <div :class="cn('flex p-2 flex', active && 'font-bold')">Tailwind</div>
//! </template>
//! ```
//!
//! ### Valid
//! ```vue
//! <template>
//!   <div :class="cn('flex p-2', active && 'font-bold')">Tailwind</div>
//! </template>
//! ```

use super::class_lists::{self, Callees, ClassList};
use vize_ast::ElementNode;
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::{Fix, LintDiagnostic, Severity, TextEdit};
use vize_linter_rule::markup::{MarkupContext, MarkupElement, MarkupRule, MarkupTraversal};
use vize_linter_rule::rule::{Rule, RuleCategory, RuleHooks, RuleMeta};
use vize_shared_lib::{FxHashSet, String, cstr};

pub(super) static META: RuleMeta = RuleMeta {
    name: "ecosystem/tailwind-no-duplicate-classes",
    description: "Disallow duplicate classes in Tailwind CSS class lists",
    category: RuleCategory::Ecosystem,
    fixable: true,
    default_severity: Severity::Warning,
};

const HELP: &str = "A class applies once however often it is listed. Remove the repeated class.";

/// Implements the `ecosystem/tailwind-no-duplicate-classes` lint rule.
#[derive(Default)]
pub struct TailwindNoDuplicateClasses {
    callees: Callees,
}

impl TailwindNoDuplicateClasses {
    /// Configure the helper calls whose arguments are class lists.
    pub fn new(callees: Option<Vec<String>>) -> Self {
        Self {
            callees: Callees::new(callees),
        }
    }

    fn check(&self, ctx: &mut LintContext<'_>, element: &MarkupElement<'_>) {
        let source = ctx.source;
        let mut lists = Vec::new();
        class_lists::collect(source, element, &self.callees, true, &mut lists);
        for list in &lists {
            check_list(ctx, list);
        }
    }
}

impl MarkupRule for TailwindNoDuplicateClasses {
    fn name(&self) -> &'static str {
        META.name
    }

    fn traversal(&self) -> MarkupTraversal {
        MarkupTraversal::Elements
    }

    fn enter_element<'a>(&self, ctx: &mut MarkupContext<'_, 'a>, element: &MarkupElement<'a>) {
        if ctx.is_template() {
            self.check(ctx.lint(), element);
        }
    }
}

impl Rule for TailwindNoDuplicateClasses {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn template_hooks(&self) -> RuleHooks {
        RuleHooks::ELEMENT
    }

    fn as_markup_rule(&self) -> Option<&dyn MarkupRule> {
        Some(self)
    }

    fn enter_element<'a>(&self, ctx: &mut LintContext<'a>, element: &ElementNode<'a>) {
        self.check(ctx, &MarkupElement::new(element));
    }
}

fn check_list(ctx: &mut LintContext<'_>, list: &ClassList<'_>) {
    let mut seen = FxHashSet::default();
    let mut previous_end = None;
    for (start, class) in list.complete_classes() {
        let end = start + class.len();
        if !seen.insert(class)
            && let Some(previous_end) = previous_end
        {
            report(ctx, list, class, (start, end), previous_end);
        }
        previous_end = Some(end);
    }
}

/// Report `class` at `start..end`; the fix removes it with the whitespace
/// that separates it from the class before it.
fn report(
    ctx: &mut LintContext<'_>,
    list: &ClassList<'_>,
    class: &str,
    (start, end): (usize, usize),
    previous_end: usize,
) {
    let range = list.range(start, end);
    let removed = list.range(previous_end, end);
    let mut diagnostic = LintDiagnostic::warn(
        ctx.current_rule,
        cstr!("Duplicate class `{class}`"),
        range.start,
        range.end,
    )
    .with_fix(Fix::new(
        cstr!("Remove the duplicate `{class}`"),
        TextEdit::delete(removed.start, removed.end),
    ));
    if !list.normalization_fix_safe {
        diagnostic.fix = None;
    }
    if let Some(help) = ctx.help_level().process(HELP) {
        diagnostic = diagnostic.with_help(help);
    }
    ctx.report(diagnostic);
}

#[cfg(test)]
mod tests;
