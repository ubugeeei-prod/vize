//! ecosystem/tailwind-no-unnecessary-whitespace
//!
//! Report extra whitespace in template class lists: whitespace at the start
//! or end of a value, and more than one space between two classes. Class
//! lists are read from `class`, `:class` (strings, template literals, object
//! keys, arrays and branches) and the string arguments of class helper calls
//! such as `cn()`, `clsx()` and `cva()`.
//!
//! A run of whitespace that breaks the line is kept, so long class lists may
//! wrap; only spaces left at the end of a line are reported there.
//!
//! Next to an interpolation or a `+` operand one space is kept, because it
//! separates the class from the neighbouring value.
//!
//! ## Examples
//!
//! ### Invalid
//! ```vue
//! <template>
//!   <div class=" flex  items-center ">Tailwind</div>
//! </template>
//! ```
//!
//! ### Valid
//! ```vue
//! <template>
//!   <div class="flex items-center">Tailwind</div>
//! </template>
//! ```

use super::class_lists::{self, Callees, ClassList, Edge};
use vize_ast::ElementNode;
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::{Fix, LintDiagnostic, Severity, TextEdit};
use vize_linter_rule::markup::{MarkupContext, MarkupElement, MarkupRule, MarkupTraversal};
use vize_linter_rule::rule::{Rule, RuleCategory, RuleHooks, RuleMeta};
use vize_shared_lib::String;

pub(super) static META: RuleMeta = RuleMeta {
    name: "ecosystem/tailwind-no-unnecessary-whitespace",
    description: "Disallow unnecessary whitespace in Tailwind CSS class lists",
    category: RuleCategory::Ecosystem,
    fixable: true,
    default_severity: Severity::Warning,
};

const HELP: &str = "Class lists need one space between classes. Extra whitespace makes diffs noisy and hides duplicate or conflicting classes.";

/// Implements the `ecosystem/tailwind-no-unnecessary-whitespace` lint rule.
#[derive(Default)]
pub struct TailwindNoUnnecessaryWhitespace {
    callees: Callees,
    /// Reject line breaks too. Off by default.
    single_line: bool,
}

impl TailwindNoUnnecessaryWhitespace {
    /// Configure the helper calls and whether line breaks are kept.
    pub fn new(callees: Option<Vec<String>>, allow_multiline: bool) -> Self {
        Self {
            callees: Callees::new(callees),
            single_line: !allow_multiline,
        }
    }

    fn check(&self, ctx: &mut LintContext<'_>, element: &MarkupElement<'_>) {
        let source = ctx.source;
        let mut lists = Vec::new();
        class_lists::collect(source, element, &self.callees, true, &mut lists);
        for list in &lists {
            check_list(ctx, list, self.single_line);
        }
    }
}

impl MarkupRule for TailwindNoUnnecessaryWhitespace {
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

impl Rule for TailwindNoUnnecessaryWhitespace {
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

fn check_list(ctx: &mut LintContext<'_>, list: &ClassList<'_>, single_line: bool) {
    let length = list.text.len();
    for (start, end, whitespace) in class_lists::runs(list.text) {
        let Some(run) = list.text.get(start..end).filter(|_| whitespace) else {
            continue;
        };
        let wanted = wanted_run(run, start == 0, end == length, list, single_line);
        if run != wanted {
            report(ctx, list, (start, end), &wanted);
        }
    }
}

/// The whitespace a run should be.
fn wanted_run(
    run: &str,
    at_start: bool,
    at_end: bool,
    list: &ClassList<'_>,
    single_line: bool,
) -> String {
    // A wrapped list may also open and close on its own lines.
    if !single_line && run.contains(['\n', '\r']) {
        return line_break_run(run);
    }
    let separates = match (at_start, at_end) {
        // The whole list is whitespace: one space only between two values.
        (true, true) => list.leading == Edge::Joined && list.trailing == Edge::Joined,
        (true, false) => list.leading == Edge::Joined,
        (false, true) => list.trailing == Edge::Joined,
        (false, false) => true,
    };
    if separates {
        String::from(" ")
    } else {
        String::default()
    }
}

/// A run that breaks the line, without spaces left before each line break.
fn line_break_run(run: &str) -> String {
    let last_break = run.rfind(['\n', '\r']).map_or(0, |index| index + 1);
    let (lines, indent) = run.split_at_checked(last_break).unwrap_or((run, ""));
    let mut wanted = lines
        .chars()
        .filter(|character| matches!(character, '\n' | '\r'))
        .collect::<String>();
    wanted.push_str(indent);
    wanted
}

fn report(ctx: &mut LintContext<'_>, list: &ClassList<'_>, run: (usize, usize), wanted: &str) {
    let range = list.range(run.0, run.1);
    let (message, fix) = match wanted {
        "" => (
            "Unnecessary whitespace in class list",
            "Remove the whitespace",
        ),
        " " => (
            "Use a single space between classes",
            "Replace the whitespace with one space",
        ),
        _ => (
            "Unnecessary spaces at the end of a line in class list",
            "Remove the spaces before the line break",
        ),
    };
    let mut diagnostic = LintDiagnostic::warn(ctx.current_rule, message, range.start, range.end)
        .with_fix(Fix::new(
            fix,
            TextEdit::replace(range.start, range.end, wanted),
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
