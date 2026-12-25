//! `vue/prefer-const`
//!
//! Report `let` and `var` bindings that neither the script nor the template
//! reassigns. A template update such as `counter++` is a write, so the
//! binding stays `let`. Parameters and `const` stay quiet.
//!
//! As in ESLint `prefer-const`, a binding without an initializer counts when
//! one plain `=` statement in its own block writes it (`let late; late = 5;`),
//! and a binding that is never written does not.

use vize_ast::RootNode;

use super::decide::Which;
use super::options::{PreferConstOptions, UnusedOptions};
use super::run::report;
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::Severity;
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};

static META: RuleMeta = RuleMeta {
    name: "vue/prefer-const",
    description: "Require const for bindings the script and template never reassign",
    category: RuleCategory::Recommended,
    fixable: false,
    default_severity: Severity::Warning,
};

/// `let` and `var` that the script and the template never reassign.
#[derive(Default)]
pub struct PreferConst {
    options: PreferConstOptions,
}

impl PreferConst {
    /// Rule with `linter.ruleOptions["vue/prefer-const"]` applied.
    pub fn from_options(options: &vize_shared_lib::config::PreferConstOptions) -> Self {
        Self {
            options: PreferConstOptions::from_config(options),
        }
    }
}

impl Rule for PreferConst {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn template_hooks(&self) -> vize_linter_rule::rule::RuleHooks {
        vize_linter_rule::rule::RuleHooks::TEMPLATE
    }

    fn run_on_template<'a>(&self, ctx: &mut LintContext<'a>, root: &RootNode<'a>) {
        if ctx.sfc_descriptor().is_none() {
            return;
        }
        report(
            ctx,
            Some(root),
            Which::PreferConst,
            &UnusedOptions::default(),
            &self.options,
            META.name,
        );
    }

    fn run_on_sfc<'a>(&self, ctx: &mut LintContext<'a>) {
        let Some(descriptor) = ctx.sfc_descriptor() else {
            return;
        };
        if descriptor.template.is_some() {
            return;
        }
        report(
            ctx,
            None,
            Which::PreferConst,
            &UnusedOptions::default(),
            &self.options,
            META.name,
        );
    }
}
