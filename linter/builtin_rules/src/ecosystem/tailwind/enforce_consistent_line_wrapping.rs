//! ecosystem/tailwind-enforce-consistent-line-wrapping
//!
//! Report a static `class` value whose line is longer than the print width,
//! or a wrapped value that is not wrapped the same way, with a fix that wraps
//! it: each class line is indented one level deeper than the attribute's line
//! and filled up to the print width, or holds at most `classesPerLine`
//! classes. A value that fits on its line is left alone.
//!
//! The print width defaults to the formatter's `printWidth`, so `vize fmt`
//! output passes; without a Vize config it is 80.
//!
//! Like the other Tailwind rules, it checks only files that have a Tailwind
//! CSS entry (`linter.tailwind.entry`); plain class names of other projects
//! are left alone. The entry file itself is not loaded.
//!
//! Only static `class` values can hold line breaks, so `:class` strings and
//! helper arguments are not wrapped. A formatter that rewrites class values
//! undoes this layout, so the rule is meant for projects whose formatter
//! leaves them alone.
//!
//! ## Examples
//!
//! ### Invalid
//! ```vue
//! <template>
//!   <div class="flex items-center justify-between gap-4 rounded-lg border border-slate-200 bg-white p-4 shadow-sm">Card</div>
//! </template>
//! ```
//!
//! ### Valid
//! ```vue
//! <template>
//!   <div class="
//!     flex items-center justify-between gap-4 rounded-lg border border-slate-200
//!     bg-white p-4 shadow-sm
//!   ">Card</div>
//! </template>
//! ```

use super::class_lists::ClassList;
use super::document;
use super::settings::{EntryLookup, TailwindConfig};
use vize_ast::RootNode;
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::{Fix, LintDiagnostic, Severity, TextEdit};
use vize_linter_rule::ir::TemplateSyntax;
use vize_linter_rule::markup::{MarkupContext, MarkupDocument, MarkupRule, MarkupTraversal};
use vize_linter_rule::rule::{Rule, RuleCategory, RuleHooks, RuleMeta};
use vize_shared_lib::{String, cstr};

pub(super) static META: RuleMeta = RuleMeta {
    name: "ecosystem/tailwind-enforce-consistent-line-wrapping",
    description: "Enforce consistent line wrapping of long Tailwind CSS class lists",
    category: RuleCategory::Ecosystem,
    fixable: true,
    default_severity: Severity::Warning,
};

const HELP: &str =
    "Long class lists are easier to read and review when each line stays within the print width.";
const DEFAULT_PRINT_WIDTH: usize = 80;

/// Implements the `ecosystem/tailwind-enforce-consistent-line-wrapping` lint rule.
pub struct TailwindEnforceConsistentLineWrapping {
    config: TailwindConfig,
    print_width: usize,
    classes_per_line: usize,
}

impl Default for TailwindEnforceConsistentLineWrapping {
    fn default() -> Self {
        Self::new(None, None)
    }
}

impl TailwindEnforceConsistentLineWrapping {
    /// Wrap at `print_width` (80) and, when set, after `classes_per_line`
    /// classes. Without `linter.tailwind` settings it checks nothing.
    pub fn new(print_width: Option<u32>, classes_per_line: Option<u32>) -> Self {
        Self::configured(TailwindConfig::default(), print_width, classes_per_line)
    }

    pub(super) fn configured(
        config: TailwindConfig,
        print_width: Option<u32>,
        classes_per_line: Option<u32>,
    ) -> Self {
        Self {
            config,
            print_width: print_width.map_or(DEFAULT_PRINT_WIDTH, |width| width as usize),
            classes_per_line: classes_per_line.unwrap_or(0) as usize,
        }
    }

    fn check(&self, ctx: &mut LintContext<'_>, document: &MarkupDocument<'_>) {
        if !document.is_template() {
            return;
        }
        // The same opt-in as the design-system rules: a file without a
        // Tailwind CSS entry is not a Tailwind file. A configured entry that
        // is missing still marks one; this rule does not load it.
        if matches!(
            self.config.entry_for(ctx.filename),
            EntryLookup::Unset | EntryLookup::Unmatched
        ) {
            return;
        }
        let source = ctx.source;
        let lists = document::class_lists(source, document, &self.config);
        for list in lists.iter().filter(|list| list.attribute) {
            self.check_list(ctx, source, list);
        }
    }

    fn check_list(&self, ctx: &mut LintContext<'_>, source: &str, list: &ClassList<'_>) {
        let classes = list.text.split_ascii_whitespace().collect::<Vec<_>>();
        if classes.len() < 2 {
            return;
        }
        let start = list.start as usize;
        let end = start + list.text.len();
        let line_start = source
            .get(..start)
            .and_then(|before| before.rfind('\n'))
            .map_or(0, |index| index + 1);
        let line = source.get(line_start..).unwrap_or("");
        let indent = line
            .get(..line.len() - line.trim_start_matches([' ', '\t']).len())
            .unwrap_or("");
        let wrapped = list.text.contains('\n');
        if !wrapped {
            let line_end = source
                .get(end..)
                .and_then(|after| after.find('\n'))
                .map_or(source.len(), |index| end + index);
            let width = source
                .get(line_start..line_end)
                .map_or(0, |line| line.chars().count());
            if width <= self.print_width
                && (self.classes_per_line == 0 || classes.len() <= self.classes_per_line)
            {
                return;
            }
        }
        let wanted = self.layout(&classes, indent);
        if wrapped && list.text == wanted {
            return;
        }
        let range = list.range(0, list.text.len());
        let message = if wrapped {
            String::from("Class list is not wrapped consistently")
        } else if self.classes_per_line != 0 && classes.len() > self.classes_per_line {
            cstr!(
                "Class list has more than {} classes on one line",
                self.classes_per_line
            )
        } else {
            cstr!(
                "Class list makes its line longer than {} characters",
                self.print_width
            )
        };
        let mut diagnostic =
            LintDiagnostic::warn(ctx.current_rule, message, range.start, range.end).with_fix(
                Fix::new(
                    "Wrap the class list",
                    TextEdit::replace(range.start, range.end, wanted),
                ),
            );
        if let Some(help) = ctx.help_level().process(HELP) {
            diagnostic = diagnostic.with_help(help);
        }
        ctx.report(diagnostic);
    }

    /// The wrapped value: one indented line per group of classes, then the
    /// closing quote on the attribute's own indentation.
    fn layout(&self, classes: &[&str], indent: &str) -> String {
        let step = if indent.contains('\t') { "\t" } else { "  " };
        let mut inner = String::from(indent);
        inner.push_str(step);
        let mut text = String::default();
        let mut line = String::default();
        let mut count = 0;
        for class in classes {
            let full = self.classes_per_line != 0 && count == self.classes_per_line;
            let width = inner.chars().count() + line.chars().count() + 1 + class.chars().count();
            if count > 0 && (full || width > self.print_width) {
                push_line(&mut text, &inner, &line);
                line.clear();
                count = 0;
            }
            if count > 0 {
                line.push(' ');
            }
            line.push_str(class);
            count += 1;
        }
        push_line(&mut text, &inner, &line);
        text.push('\n');
        text.push_str(indent);
        text
    }
}

fn push_line(text: &mut String, inner: &str, line: &str) {
    text.push('\n');
    text.push_str(inner);
    text.push_str(line);
}

impl MarkupRule for TailwindEnforceConsistentLineWrapping {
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

impl Rule for TailwindEnforceConsistentLineWrapping {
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
