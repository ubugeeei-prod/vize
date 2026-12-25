//! ecosystem/tailwind-no-unknown-classes
//!
//! Report a class that Tailwind generates no CSS for, such as the typo
//! `rounded-wer`. The answer comes from the design system of the project's
//! Tailwind v4 CSS entry (`linter.tailwind.entry`), so theme values,
//! `@utility` and `@custom-variant` definitions and plugins count as known.
//!
//! Classes that other CSS defines are not Tailwind's to know. The rule skips
//! classes the component's own `<style>` blocks select, the `group` and
//! `peer` markers (also named, as in `group/item`), and classes matching the
//! `ignore` option's regular expressions.
//!
//! ## Examples
//!
//! ### Invalid
//! ```vue
//! <template>
//!   <div class="flex rounded-wer">Tailwind</div>
//! </template>
//! ```
//!
//! ### Valid
//! ```vue
//! <template>
//!   <div class="flex rounded-lg">Tailwind</div>
//! </template>
//! ```

use super::document;
use super::settings::TailwindConfig;
use regex::Regex;
use vize_ast::RootNode;
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::{LintDiagnostic, Severity};
use vize_linter_rule::ir::TemplateSyntax;
use vize_linter_rule::markup::{MarkupContext, MarkupDocument, MarkupRule, MarkupTraversal};
use vize_linter_rule::rule::{Rule, RuleCategory, RuleHooks, RuleMeta};
use vize_shared_lib::{FxHashSet, String, cstr};

pub(super) static META: RuleMeta = RuleMeta {
    name: "ecosystem/tailwind-no-unknown-classes",
    description: "Disallow classes that Tailwind CSS does not generate",
    category: RuleCategory::Ecosystem,
    fixable: false,
    default_severity: Severity::Warning,
};

const HELP: &str = "Tailwind generates no CSS for this class. Fix the spelling, define it with `@utility` in the Tailwind CSS entry, or add it to the rule's `ignore` option when other CSS defines it.";

/// Implements the `ecosystem/tailwind-no-unknown-classes` lint rule.
#[derive(Default)]
pub struct TailwindNoUnknownClasses {
    config: TailwindConfig,
    ignore: Vec<Regex>,
}

impl TailwindNoUnknownClasses {
    pub(super) fn configured(config: TailwindConfig, ignore: &[String]) -> Self {
        Self {
            config,
            ignore: ignore
                .iter()
                .filter_map(|pattern| Regex::new(pattern).ok())
                .collect(),
        }
    }

    fn check(&self, ctx: &mut LintContext<'_>, document: &MarkupDocument<'_>) {
        if !document.is_template() {
            return;
        }
        let source = ctx.source;
        let lists = document::class_lists(source, document, &self.config);
        let Some(facts) = document::facts(ctx, &self.config, &lists, false) else {
            return;
        };
        let styled = style_classes(ctx);
        for list in &lists {
            for (start, class) in list.complete_classes() {
                let known = facts.get(class).is_none_or(|facts| facts.known);
                if known || is_marker(class) || styled.contains(class) || self.ignored(class) {
                    continue;
                }
                let range = list.range(start, start + class.len());
                let mut diagnostic = LintDiagnostic::warn(
                    ctx.current_rule,
                    cstr!("Unknown Tailwind CSS class `{class}`"),
                    range.start,
                    range.end,
                );
                if let Some(help) = ctx.help_level().process(HELP) {
                    diagnostic = diagnostic.with_help(help);
                }
                ctx.report(diagnostic);
            }
        }
    }

    fn ignored(&self, class: &str) -> bool {
        self.ignore.iter().any(|pattern| pattern.is_match(class))
    }
}

/// `group` and `peer`, optionally named: markers Tailwind's variants read.
fn is_marker(class: &str) -> bool {
    let name = class.rsplit(':').next().unwrap_or(class);
    ["group", "peer"].iter().any(|marker| {
        name.strip_prefix(marker)
            .is_some_and(|rest| rest.is_empty() || rest.starts_with('/'))
    })
}

/// Class names the SFC's `<style>` blocks select. Hosts that lint only the
/// template hand over no descriptor, so the SFC is read from its file.
fn style_classes(ctx: &LintContext<'_>) -> FxHashSet<String> {
    let mut classes = FxHashSet::default();
    if let Some(descriptor) = ctx.sfc_descriptor() {
        for style in &descriptor.styles {
            selected_classes(style.content.as_ref(), &mut classes);
        }
        return classes;
    }
    let file;
    let source = if ctx.source.contains("<style") {
        ctx.source
    } else if ctx.filename.ends_with(".vue")
        && let Ok(text) = std::fs::read_to_string(ctx.filename)
    {
        file = text;
        file.as_str()
    } else {
        return classes;
    };
    let mut rest = source;
    while let Some(open) = rest.find("<style") {
        let block = rest.get(open..).unwrap_or("");
        let body_start = block.find('>').map_or(block.len(), |index| index + 1);
        let body_end = block.find("</style").unwrap_or(block.len());
        selected_classes(block.get(body_start..body_end).unwrap_or(""), &mut classes);
        rest = block.get(body_end.max(body_start)..).unwrap_or("");
        if rest.is_empty() {
            break;
        }
        rest = rest.get(1..).unwrap_or("");
    }
    classes
}

/// Every `.name` a style sheet selects.
fn selected_classes(content: &str, classes: &mut FxHashSet<String>) {
    let mut rest = content;
    while let Some(dot) = rest.find('.') {
        let after = rest.get(dot + 1..).unwrap_or("");
        let name_end = after
            .find(|c: char| !(c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '\\'))
            .unwrap_or(after.len());
        if let Some(name) = after.get(..name_end).filter(|name| {
            name.chars()
                .next()
                .is_some_and(|c| c.is_ascii_alphabetic() || c == '-' || c == '_')
        }) {
            classes.insert(name.replace('\\', "").as_str().into());
        }
        rest = after.get(name_end..).unwrap_or("");
    }
}

impl MarkupRule for TailwindNoUnknownClasses {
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

impl Rule for TailwindNoUnknownClasses {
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
