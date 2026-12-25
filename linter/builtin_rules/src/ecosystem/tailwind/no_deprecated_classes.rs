//! ecosystem/tailwind-no-deprecated-classes
//!
//! Report a class name Tailwind CSS v4 replaced, with a fix to the current
//! name. Tailwind itself names the replacement: a legacy name such as
//! `flex-grow`, `overflow-ellipsis` or `bg-left-top` canonicalizes to a
//! different utility (`grow`, `text-ellipsis`, `bg-top-left`) with the same
//! CSS. When the installed Tailwind no longer knows a v3 name at all, the
//! renames from Tailwind's v4 upgrade guide apply, and the removed opacity
//! utilities (`bg-opacity-50` and the like) are reported without a fix,
//! because their replacement is an opacity modifier on the color class.
//!
//! An arbitrary value that has a theme spelling is not deprecated; see
//! `ecosystem/tailwind-enforce-canonical-classes`.
//!
//! ## Examples
//!
//! ### Invalid
//! ```vue
//! <template>
//!   <div class="flex flex-grow">Tailwind</div>
//! </template>
//! ```
//!
//! ### Valid
//! ```vue
//! <template>
//!   <div class="flex grow">Tailwind</div>
//! </template>
//! ```

use super::candidate::Candidate;
use super::design_system::Facts;
use super::document;
use super::settings::TailwindConfig;
use vize_ast::RootNode;
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::{Fix, LintDiagnostic, Severity, TextEdit};
use vize_linter_rule::ir::TemplateSyntax;
use vize_linter_rule::markup::{MarkupContext, MarkupDocument, MarkupRule, MarkupTraversal};
use vize_linter_rule::rule::{Rule, RuleCategory, RuleHooks, RuleMeta};
use vize_shared_lib::{String, cstr};

pub(super) static META: RuleMeta = RuleMeta {
    name: "ecosystem/tailwind-no-deprecated-classes",
    description: "Disallow Tailwind CSS class names that Tailwind v4 replaced",
    category: RuleCategory::Ecosystem,
    fixable: true,
    default_severity: Severity::Warning,
};

const HELP: &str = "Tailwind CSS v4 replaced this class name. The current name generates the same CSS and keeps working when the legacy name is removed.";

/// v3 names that Tailwind v4's upgrade guide renames, for installs that no
/// longer generate them. Exact names avoid turning a typo or an invalid
/// negative utility into another unknown class.
const RENAMED: &[(&str, &str)] = &[
    ("flex-grow", "grow"),
    ("flex-grow-0", "grow-0"),
    ("flex-shrink", "shrink"),
    ("flex-shrink-0", "shrink-0"),
    ("overflow-ellipsis", "text-ellipsis"),
    ("decoration-slice", "box-decoration-slice"),
    ("decoration-clone", "box-decoration-clone"),
];

/// Utilities removed in v4 in favor of an opacity modifier.
const OPACITY: &[&str] = &[
    "bg-opacity-",
    "text-opacity-",
    "border-opacity-",
    "divide-opacity-",
    "ring-opacity-",
    "placeholder-opacity-",
];

/// Implements the `ecosystem/tailwind-no-deprecated-classes` lint rule.
#[derive(Default)]
pub struct TailwindNoDeprecatedClasses {
    config: TailwindConfig,
}

/// What replaces a deprecated class.
enum Replacement {
    Class(String),
    OpacityModifier,
}

impl TailwindNoDeprecatedClasses {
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
                let Some(replacement) =
                    facts.get(class).and_then(|facts| replacement(class, facts))
                else {
                    continue;
                };
                let range = list.range(start, start + class.len());
                let mut diagnostic = match &replacement {
                    Replacement::Class(name) => LintDiagnostic::warn(
                        ctx.current_rule,
                        cstr!("`{class}` is a legacy Tailwind CSS class; use `{name}`"),
                        range.start,
                        range.end,
                    )
                    .with_fix(Fix::new(
                        cstr!("Write `{name}`"),
                        TextEdit::replace(range.start, range.end, name.as_str()),
                    )),
                    Replacement::OpacityModifier => LintDiagnostic::warn(
                        ctx.current_rule,
                        cstr!(
                            "`{class}` was removed in Tailwind CSS v4; add an opacity modifier to the color class instead, such as `bg-black/50`"
                        ),
                        range.start,
                        range.end,
                    ),
                };
                if let Some(help) = ctx.help_level().process(HELP) {
                    diagnostic = diagnostic.with_help(help);
                }
                ctx.report(diagnostic);
            }
        }
    }
}

/// The replacement Tailwind gives `class`, if it is deprecated.
fn replacement(class: &str, facts: &Facts) -> Option<Replacement> {
    let candidate = Candidate::parse(class);
    if candidate.is_arbitrary() {
        return None;
    }
    if facts.known {
        let canonical = facts.canonical.as_deref()?;
        let renamed = Candidate::parse(canonical);
        return (canonical != class && renamed.utility != candidate.utility)
            .then(|| Replacement::Class(canonical.into()));
    }
    let utility = candidate.utility;
    if OPACITY.iter().any(|prefix| utility.starts_with(prefix)) {
        return Some(Replacement::OpacityModifier);
    }
    let (_, new) = RENAMED.iter().find(|(old, _)| utility == *old)?;
    let mut name = String::from(candidate.variants);
    name.push_str(new);
    if candidate.important {
        name.push('!');
    }
    Some(Replacement::Class(name))
}

impl MarkupRule for TailwindNoDeprecatedClasses {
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

impl Rule for TailwindNoDeprecatedClasses {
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
