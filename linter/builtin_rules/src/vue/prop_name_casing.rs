//! vue/prop-name-casing
//!
//! Enforce a casing for **declared** prop names.
//!
//! This is a rule about the component's own declaration, not about how a parent
//! writes the attribute in a template — that is `vue/attribute-hyphenation`.
//! Reporting the template side here duplicated every `attribute-hyphenation`
//! finding under a second rule name and matched no upstream finding at all.
//!
//! ## Options
//!
//! - `camelCase` (default)
//! - `snake_case`
//!
//! ## Coverage
//!
//! Props declared through `defineProps` — runtime array, runtime object and
//! type-literal spellings alike — and Options API object/array declarations
//! are checked at their complete written declaration ranges. A template
//! literal with no expressions is a static name. An imported props type is
//! resolved from the SFC path when the file has no `<template>`.
//!
//! ## Examples
//!
//! ### Invalid
//! ```vue
//! <script setup>
//! defineProps({ 'my-prop': String })
//! </script>
//! ```
//!
//! ### Valid
//! ```vue
//! <script setup>
//! defineProps({ myProp: String })
//! </script>
//! ```

use vize_ast::RootNode;
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::{LintDiagnostic, Severity};
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};

mod casing;
mod declarations;
#[cfg(test)]
mod tests;

use casing::{is_camel_case, is_snake_case};
use declarations::declarations;

static META: RuleMeta = RuleMeta {
    name: "vue/prop-name-casing",
    description: "Enforce a casing for declared prop names",
    category: RuleCategory::StronglyRecommended,
    fixable: false,
    default_severity: Severity::Warning,
};

/// Casing required of a declared prop name.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum PropNameCasingOption {
    #[default]
    /// Require `camelCase` prop declarations.
    CamelCase,
    /// Require `snake_case` prop declarations.
    SnakeCase,
}

impl PropNameCasingOption {
    fn accepts(self, name: &str) -> bool {
        match self {
            Self::CamelCase => is_camel_case(name),
            Self::SnakeCase => is_snake_case(name),
        }
    }

    fn label(self) -> &'static str {
        match self {
            Self::CamelCase => "camelCase",
            Self::SnakeCase => "snake_case",
        }
    }
}

/// Enforce a casing for declared prop names
#[derive(Default)]
pub struct PropNameCasing {
    /// Required spelling for declared prop names.
    pub casing: PropNameCasingOption,
}

impl PropNameCasing {
    fn check(&self, ctx: &mut LintContext<'_>) {
        let offending: Vec<_> = declarations(ctx)
            .into_iter()
            .filter(|declaration| !self.casing.accepts(declaration.name.as_str()))
            .collect();
        for declaration in offending {
            let message = ctx.t_fmt(
                "vue/prop-name-casing.message",
                &[
                    ("name", declaration.name.as_str()),
                    ("casing", self.casing.label()),
                ],
            );
            let help = ctx.t(match self.casing {
                PropNameCasingOption::CamelCase => "vue/prop-name-casing.help",
                PropNameCasingOption::SnakeCase => "vue/prop-name-casing.help_snake",
            });
            ctx.report_in_sfc(
                LintDiagnostic::warn(META.name, message, declaration.start, declaration.end)
                    .with_help(help),
            );
        }
    }
}

impl Rule for PropNameCasing {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn template_hooks(&self) -> vize_linter_rule::rule::RuleHooks {
        vize_linter_rule::rule::RuleHooks::TEMPLATE
    }

    fn run_on_sfc<'a>(&self, ctx: &mut LintContext<'a>) {
        if ctx
            .sfc_descriptor()
            .is_some_and(|descriptor| descriptor.template.is_none())
        {
            self.check(ctx);
        }
    }

    fn run_on_template<'a>(&self, ctx: &mut LintContext<'a>, _root: &RootNode<'a>) {
        if !ctx.has_analysis() {
            return;
        }
        self.check(ctx);
    }
}
