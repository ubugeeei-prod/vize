//! vue/v-slot-style
//!
//! Enforce `v-slot` directive style.
//!
//! ## Options
//!
//! The style is chosen per *position*, not once for the whole rule, because the
//! default slot on a component reads best without any argument at all:
//!
//! - `at_component` (default `v-slot`): the default slot written directly on a
//!   component, as in `<MyComponent v-slot="props">`.
//! - `default_slot` (default `shorthand`): the default slot on a `<template>`,
//!   as in `<template #default="props">`.
//! - `named` (default `shorthand`): any named slot, as in `<template #header>`.
//!   A dynamic argument (`#[name]`) is a named slot.
//!
//! ## Examples
//!
//! ### Invalid
//! ```vue
//! <template v-slot:header>...</template>
//! <MyComponent #default="props">...</MyComponent>
//! ```
//!
//! ### Valid
//! ```vue
//! <template #header>...</template>
//! <MyComponent v-slot="props">...</MyComponent>
//! ```

use vize_ast::{DirectiveNode, ElementNode};
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::{LintDiagnostic, Severity};
use vize_linter_rule::markup::{
    MarkupContext, MarkupDirective, MarkupElement, MarkupRule, MarkupTraversal,
};
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};

mod fix;
mod position;

use position::{SlotPosition, actual_style, argument_text, slot_argument, slot_position};

static META: RuleMeta = RuleMeta {
    name: "vue/v-slot-style",
    description: "Enforce `v-slot` directive style",
    category: RuleCategory::StronglyRecommended,
    fixable: true,
    default_severity: Severity::Warning,
};

/// Style preference for one `v-slot` position.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum VSlotStyleOption {
    /// `#name`
    #[default]
    Shorthand,
    /// `v-slot:name`
    Longform,
    /// `v-slot`, with no argument at all
    VSlot,
}

/// Enforce v-slot directive style
pub struct VSlotStyle {
    /// Style for the default slot written on a component.
    pub at_component: VSlotStyleOption,
    /// Style for the default slot written on a `<template>`.
    pub default_slot: VSlotStyleOption,
    /// Style for a named slot.
    pub named: VSlotStyleOption,
}

impl Default for VSlotStyle {
    fn default() -> Self {
        Self {
            at_component: VSlotStyleOption::VSlot,
            default_slot: VSlotStyleOption::Shorthand,
            named: VSlotStyleOption::Shorthand,
        }
    }
}

impl VSlotStyle {
    /// One style for every position, the shape of the single-string option.
    pub fn uniform(style: VSlotStyleOption) -> Self {
        Self {
            at_component: style,
            default_slot: style,
            named: style,
        }
    }

    fn expected(&self, position: SlotPosition) -> VSlotStyleOption {
        match position {
            SlotPosition::AtComponent => self.at_component,
            SlotPosition::DefaultOnTemplate => self.default_slot,
            SlotPosition::Named => self.named,
        }
    }

    fn check(
        &self,
        ctx: &mut LintContext<'_>,
        element: &MarkupElement<'_>,
        directive: &MarkupDirective<'_>,
    ) {
        if !directive.name_eq("slot") {
            return;
        }
        let expected = self.expected(slot_position(element, directive));
        let actual = actual_style(ctx.source, directive);
        if actual == expected {
            return;
        }

        let written = slot_argument(ctx.source, directive).unwrap_or("v-slot");
        let name = argument_text(ctx.source, directive).unwrap_or("default");
        let message = match expected {
            VSlotStyleOption::Shorthand => ctx.t_fmt(
                "vue/v-slot-style.message_shorthand",
                &[("name", name), ("actual", written)],
            ),
            VSlotStyleOption::Longform => ctx.t_fmt(
                "vue/v-slot-style.message_longform",
                &[("name", name), ("actual", written)],
            ),
            VSlotStyleOption::VSlot => {
                ctx.t_fmt("vue/v-slot-style.message_v_slot", &[("actual", written)])
            }
        };
        let help = ctx.t("vue/v-slot-style.help");
        let range = directive.range();
        let mut diagnostic =
            LintDiagnostic::warn(ctx.current_rule, message, range.start, range.end);
        if let Some(processed) = ctx.help_level().process(help.as_ref()) {
            diagnostic = diagnostic.with_help(processed);
        }
        if !ctx.is_petite_vue()
            && let Some(fix) = fix::slot_fix(ctx.source, directive, actual, expected, help.as_ref())
        {
            diagnostic = diagnostic.with_fix(fix);
        }
        ctx.report(diagnostic);
    }
}

impl MarkupRule for VSlotStyle {
    fn name(&self) -> &'static str {
        META.name
    }

    fn traversal(&self) -> MarkupTraversal {
        MarkupTraversal::Directives
    }

    fn enter_directive<'a>(
        &self,
        ctx: &mut MarkupContext<'_, 'a>,
        element: &MarkupElement<'a>,
        directive: &MarkupDirective<'a>,
    ) {
        self.check(ctx.lint(), element, directive);
    }
}

impl Rule for VSlotStyle {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn as_markup_rule(&self) -> Option<&dyn MarkupRule> {
        Some(self)
    }

    fn check_directive<'a>(
        &self,
        ctx: &mut LintContext<'a>,
        element: &ElementNode<'a>,
        directive: &DirectiveNode<'a>,
    ) {
        self.check(
            ctx,
            &MarkupElement::new(element),
            &MarkupDirective::from_relief(directive),
        );
    }
}

#[cfg(test)]
#[expect(clippy::string_slice, reason = "tests assert by panicking")]
mod tests;
