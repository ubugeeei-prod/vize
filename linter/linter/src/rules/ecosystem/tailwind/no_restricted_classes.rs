//! ecosystem/tailwind-no-restricted-classes
//!
//! Enforce project-specific class restrictions in Vue templates. Exact names
//! and regular expressions match complete, statically written class tokens in
//! attributes, bindings and configured helper calls. The first matching entry
//! reports each occurrence once, with the project's optional explanation.
//! Configured helper calls in standalone JavaScript and TypeScript modules
//! use the same restrictions, authored ranges and suppression policy.
//! This opt-in rule needs no Tailwind installation or CSS entry and has no fix.
//!
//! ## Examples
//!
//! ### Invalid
//! ```vue
//! <template>
//!   <div class="text-red-500" />
//! </template>
//! ```
//!
//! ### Valid
//! ```vue
//! <template>
//!   <div class="text-current" />
//! </template>
//! ```

use super::class_lists::{self, Callees};
use crate::context::LintContext;
use crate::diagnostic::{LintDiagnostic, Severity};
use crate::ir::TemplateSyntax;
use crate::markup::{MarkupContext, MarkupDocument, MarkupRule, MarkupTraversal};
use crate::rule::{Rule, RuleCategory, RuleHooks, RuleMeta};
use regex::Regex;
use vize_ast::RootNode;
use vize_shared_lib::config::{TailwindClassRestriction, TailwindRestrictedClassesOptions};
use vize_shared_lib::{String, cstr};

pub(super) static META: RuleMeta = RuleMeta {
    name: "ecosystem/tailwind-no-restricted-classes",
    description: "Disallow project-restricted class names and patterns in Vue templates",
    category: RuleCategory::Ecosystem,
    fixable: false,
    default_severity: Severity::Warning,
};

enum Restriction {
    Name(String),
    Pattern(Regex, Option<String>),
}

/// Project-specific class policies, compiled once when configuring the rule.
#[derive(Default)]
pub struct TailwindNoRestrictedClasses {
    callees: Callees,
    restrictions: Vec<Restriction>,
    invalid: Vec<String>,
}

/// Only an explicitly configured policy registers a module callback.
pub(super) struct ConfiguredRestrictedClasses {
    rule: TailwindNoRestrictedClasses,
}

impl TailwindNoRestrictedClasses {
    pub(super) fn configured(
        callees: Option<Vec<String>>,
        options: &TailwindRestrictedClassesOptions,
    ) -> ConfiguredRestrictedClasses {
        let mut rule = Self {
            callees: Callees::new(callees),
            ..Self::default()
        };
        for restriction in &options.restrict {
            match restriction {
                TailwindClassRestriction::Name(name) => {
                    rule.restrictions.push(Restriction::Name(name.clone()));
                }
                TailwindClassRestriction::Pattern(spec) => match Regex::new(&spec.pattern) {
                    Ok(pattern) => rule
                        .restrictions
                        .push(Restriction::Pattern(pattern, spec.message.clone())),
                    Err(_) => rule
                        .invalid
                        .push(cstr!("Invalid restricted class pattern `{}`", spec.pattern)),
                },
            }
        }
        ConfiguredRestrictedClasses { rule }
    }

    fn message(&self, class: &str) -> Option<String> {
        for restriction in &self.restrictions {
            let message = match restriction {
                Restriction::Name(name) if name == class => None,
                Restriction::Pattern(pattern, message) if pattern.is_match(class) => {
                    message.as_deref()
                }
                _ => continue,
            };
            return Some(match message {
                Some(message) => cstr!("Restricted Tailwind CSS class `{class}`. {message}"),
                None => cstr!("Restricted Tailwind CSS class `{class}`"),
            });
        }
        None
    }

    fn check(&self, ctx: &mut LintContext<'_>, document: &MarkupDocument<'_>) {
        if !document.is_template() || (self.restrictions.is_empty() && self.invalid.is_empty()) {
            return;
        }
        let source = ctx.source;
        let mut lists = Vec::new();
        document.walk_elements(&mut |element| {
            class_lists::collect(source, &element, &self.callees, true, &mut lists);
        });
        self.check_lists(ctx, &lists);
    }

    fn check_lists(&self, ctx: &mut LintContext<'_>, lists: &[class_lists::ClassList<'_>]) {
        for message in &self.invalid {
            ctx.report(LintDiagnostic::error(
                ctx.current_rule,
                message.clone(),
                0,
                0,
            ));
        }
        for list in lists {
            for (start, class) in list.complete_classes() {
                let Some(message) = self.message(class) else {
                    continue;
                };
                let range = list.range(start, start + class.len());
                ctx.report(LintDiagnostic::warn(
                    ctx.current_rule,
                    message,
                    range.start,
                    range.end,
                ));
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

impl Rule for ConfiguredRestrictedClasses {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }
    fn template_hooks(&self) -> RuleHooks {
        RuleHooks::TEMPLATE
    }
    fn as_markup_rule(&self) -> Option<&dyn MarkupRule> {
        Some(&self.rule)
    }
    fn as_module_script_rule(&self, source: &str) -> Option<&dyn crate::rules::script::ScriptRule> {
        (!self.rule.invalid.is_empty()
            || (!self.rule.restrictions.is_empty() && source.contains('(')))
        .then_some(self)
    }
    fn run_on_template<'a>(&self, ctx: &mut LintContext<'a>, root: &RootNode<'a>) {
        self.rule
            .check(ctx, &MarkupDocument::new(root, TemplateSyntax::Vue));
    }
}

impl crate::rules::script::ScriptRule for ConfiguredRestrictedClasses {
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
        let lists = class_lists::collect_program(source, program, &self.rule.callees);
        let allocator = vize_shared_lib::Allocator::default();
        let mut ctx = LintContext::new(&allocator, source, context.filename);
        ctx.current_rule = META.name;
        ctx.set_help_level(context.help_level);
        // The owning module applies directives and accounts for their use once.
        ctx.set_no_inline_config(true);
        self.rule.check_lists(&mut ctx, &lists);
        for mut diagnostic in ctx.diagnostics {
            diagnostic.start += offset as u32;
            diagnostic.end += offset as u32;
            result.add_diagnostic(diagnostic);
        }
    }
}

#[cfg(test)]
mod tests;
