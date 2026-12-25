//! ecosystem/tailwind-no-conflicting-classes
//!
//! Report a class that overrides an earlier class of the same class list,
//! such as `p-4` after `p-2`. Two classes conflict when Tailwind generates
//! the same properties for them under the same variants, so `p-2 hover:p-4`
//! and `p-2 px-4` do not conflict. The answer comes from the design system of
//! the project's Tailwind v4 CSS entry (`linter.tailwind.entry`).
//!
//! Only classes written together in one value are compared: a `:class`
//! branch that replaces a static class on purpose is not a conflict.
//! Configured helper calls in standalone JavaScript and TypeScript modules
//! use the same complete authored class lists and the module's CSS entry.
//! Unconfigured calls and independent helper argument values remain separate.
//!
//! ## Examples
//!
//! ### Invalid
//! ```vue
//! <template>
//!   <div class="p-2 text-sm p-4">Tailwind</div>
//! </template>
//! ```
//!
//! ### Valid
//! ```vue
//! <template>
//!   <div class="p-4 text-sm">Tailwind</div>
//! </template>
//! ```

use super::settings::TailwindConfig;
use super::{class_lists, document};
use crate::context::LintContext;
use crate::diagnostic::{LintDiagnostic, Severity};
use crate::ir::TemplateSyntax;
use crate::markup::{MarkupContext, MarkupDocument, MarkupRule, MarkupTraversal};
use crate::rule::{Rule, RuleCategory, RuleHooks, RuleMeta};
use vize_ast::RootNode;
use vize_shared_lib::{FxHashMap, String, cstr};

pub(super) static META: RuleMeta = RuleMeta {
    name: "ecosystem/tailwind-no-conflicting-classes",
    description: "Disallow Tailwind CSS classes that override each other in one class list",
    category: RuleCategory::Ecosystem,
    fixable: false,
    default_severity: Severity::Warning,
};

const HELP: &str = "Both classes set the same properties under the same variants, so only one of them takes effect. Keep the one you mean.";

/// Implements the `ecosystem/tailwind-no-conflicting-classes` lint rule.
#[derive(Default)]
pub struct TailwindNoConflictingClasses {
    config: TailwindConfig,
}

impl TailwindNoConflictingClasses {
    pub(super) fn configured(config: TailwindConfig) -> Self {
        Self { config }
    }

    fn check(&self, ctx: &mut LintContext<'_>, document: &MarkupDocument<'_>) {
        if !document.is_template() {
            return;
        }
        let source = ctx.source;
        let lists = document::class_lists(source, document, &self.config);
        self.check_lists(ctx, &lists);
    }

    fn check_lists(&self, ctx: &mut LintContext<'_>, lists: &[class_lists::ClassList<'_>]) {
        let Some(facts) = document::facts(ctx, &self.config, lists, false) else {
            return;
        };
        for list in lists {
            let mut earlier = FxHashMap::<&str, &str>::default();
            for (start, class) in list.complete_classes() {
                let Some(signature) = facts
                    .get(class)
                    .and_then(|facts| facts.signature.as_deref())
                else {
                    continue;
                };
                match earlier.get(signature) {
                    Some(&first) if first != class => {
                        let range = list.range(start, start + class.len());
                        let properties = properties(signature);
                        let mut diagnostic = LintDiagnostic::warn(
                            ctx.current_rule,
                            cstr!("`{class}` overrides `{first}`: both set {properties}"),
                            range.start,
                            range.end,
                        );
                        if let Some(help) = ctx.help_level().process(HELP) {
                            diagnostic = diagnostic.with_help(help);
                        }
                        ctx.report(diagnostic);
                    }
                    Some(_) => {}
                    None => {
                        earlier.insert(signature, class);
                    }
                }
            }
        }
    }
}

/// The properties a signature names, without Tailwind's internal custom
/// properties when it names others too.
fn properties(signature: &str) -> String {
    let mut names = Vec::new();
    for part in signature.split('\u{3}') {
        if let Some((_, property)) = part.rsplit_once('\u{1}')
            && !names.contains(&property)
        {
            names.push(property);
        }
    }
    if names.iter().any(|name| !name.starts_with("--")) {
        names.retain(|name| !name.starts_with("--"));
    }
    let mut joined = String::default();
    for (index, name) in names.iter().enumerate() {
        if index > 0 {
            joined.push_str(", ");
        }
        joined.push('`');
        joined.push_str(name);
        joined.push('`');
    }
    joined
}

impl MarkupRule for TailwindNoConflictingClasses {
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

impl Rule for TailwindNoConflictingClasses {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn template_hooks(&self) -> RuleHooks {
        RuleHooks::TEMPLATE
    }

    fn as_markup_rule(&self) -> Option<&dyn MarkupRule> {
        Some(self)
    }

    fn as_module_script_rule(&self, source: &str) -> Option<&dyn crate::rules::script::ScriptRule> {
        source.contains('(').then_some(self)
    }

    fn run_on_template<'a>(&self, ctx: &mut LintContext<'a>, root: &RootNode<'a>) {
        self.check(ctx, &MarkupDocument::new(root, TemplateSyntax::Vue));
    }
}

impl crate::rules::script::ScriptRule for TailwindNoConflictingClasses {
    fn meta(&self) -> &'static crate::rules::script::ScriptRuleMeta {
        static SCRIPT_META: crate::rules::script::ScriptRuleMeta =
            crate::rules::script::ScriptRuleMeta {
                name: META.name,
                description: META.description,
                default_severity: META.default_severity,
            };
        &SCRIPT_META
    }

    fn uses_ast(&self) -> bool {
        true
    }

    fn check_module_program<'a>(
        &self,
        program: &'a oxc_ast::ast::Program<'a>,
        source: &str,
        offset: usize,
        context: crate::rules::script::ModuleScriptContext<'_>,
        result: &mut crate::rules::script::ScriptLintResult,
    ) {
        let lists = class_lists::collect_program(source, program, &self.config.callees);
        if lists.is_empty() {
            return;
        }
        let allocator = vize_shared_lib::Allocator::default();
        let mut ctx = LintContext::new(&allocator, source, context.filename);
        ctx.current_rule = META.name;
        ctx.set_help_level(context.help_level);
        // The module owner applies directives once after all script producers
        // join, including unused-directive tracking and --no-inline-config.
        ctx.set_no_inline_config(true);
        self.check_lists(&mut ctx, &lists);
        for mut diagnostic in ctx.diagnostics {
            diagnostic.start += offset as u32;
            diagnostic.end += offset as u32;
            result.add_diagnostic(diagnostic);
        }
    }
}

#[cfg(test)]
mod tests;
