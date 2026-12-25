//! vapor/no-vue-lifecycle-events
//!
//! Disallow @vue:xxx per-element lifecycle events in Vapor mode.
//!
//! Per-element lifecycle events like @vue:mounted, @vue:updated, etc.
//! are NOT supported in Vapor mode. Use watchEffect or onMounted from
//! setup instead.
//!
//! ## Examples
//!
//! ### Invalid
//! ```vue
//! <div @vue:mounted="handler"></div>
//! <div @vue:updated="handler"></div>
//! <div @vue:beforeUnmount="handler"></div>
//! ```
//!
//! ### Valid
//! ```vue
//! <!-- Use lifecycle hooks in script setup instead -->
//! <script setup vapor>
//! import { onMounted, onUpdated } from 'vue'
//! onMounted(() => { /* ... */ })
//! </script>
//! <div ref="el"></div>
//! ```

use vize_ast::{DirectiveNode, ElementNode, ExpressionNode};
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::Severity;
use vize_linter_rule::markup::{
    MarkupBinding, MarkupBindingKind, MarkupContext, MarkupElement, MarkupRule,
};
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};

static META: RuleMeta = RuleMeta {
    name: "vapor/no-vue-lifecycle-events",
    description: "Disallow @vue:xxx per-element lifecycle events (not supported in Vapor)",
    category: RuleCategory::Vapor,
    fixable: false,
    default_severity: Severity::Error,
};

/// Disallow @vue:xxx lifecycle events
pub struct NoVueLifecycleEvents;

/// Markup-IR entry point for `vapor/no-vue-lifecycle-events`.
///
/// An event-shaped rule expressed against the normalized [`MarkupBinding`]
/// view: it flags any event binding whose name starts with `vue:`. The same
/// logic applies to a Vue `@vue:mounted` and a JSX `v-on:vue:mounted` (both
/// project to a `MarkupBindingKind::On` binding with argument `vue:mounted`),
/// so the Vapor rule no longer needs a directive-only entry point.
impl MarkupRule for NoVueLifecycleEvents {
    fn name(&self) -> &'static str {
        META.name
    }

    fn traversal(&self) -> vize_linter_rule::markup::MarkupTraversal {
        vize_linter_rule::markup::MarkupTraversal::Bindings
    }

    fn enter_binding<'a>(
        &self,
        ctx: &mut MarkupContext<'_, 'a>,
        _element: &MarkupElement<'a>,
        binding: &MarkupBinding<'a>,
    ) {
        if binding.kind() != MarkupBindingKind::On {
            return;
        }

        let Some(lifecycle_name) = binding.arg_name().and_then(|n| n.strip_prefix("vue:")) else {
            return;
        };

        let message = ctx.lint().t_fmt(
            "vapor/no-vue-lifecycle-events.message",
            &[("event", lifecycle_name)],
        );
        let help = ctx.lint().t("vapor/no-vue-lifecycle-events.help");
        ctx.lint()
            .error_at_with_help(message, binding.range(), help);
    }
}

impl Rule for NoVueLifecycleEvents {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn as_markup_rule(&self) -> Option<&dyn MarkupRule> {
        Some(self)
    }

    fn check_directive<'a>(
        &self,
        ctx: &mut LintContext<'a>,
        _element: &ElementNode<'a>,
        directive: &DirectiveNode<'a>,
    ) {
        if directive.name != "on" {
            return;
        }

        let event_name = match &directive.arg {
            Some(ExpressionNode::Simple(s)) => s.content,
            _ => return,
        };

        if let Some(lifecycle_name) = event_name.strip_prefix("vue:") {
            ctx.error_with_help(
                ctx.t_fmt(
                    "vapor/no-vue-lifecycle-events.message",
                    &[("event", lifecycle_name)],
                ),
                &directive.loc,
                ctx.t("vapor/no-vue-lifecycle-events.help"),
            );
        }
    }
}

#[cfg(test)]
mod tests {
    use super::NoVueLifecycleEvents;
    use vize_linter::Linter;
    use vize_linter::RuleRegistry;

    fn create_linter() -> Linter {
        let mut registry = RuleRegistry::new();
        registry.register(Box::new(NoVueLifecycleEvents));
        Linter::with_registry(registry)
    }

    #[test]
    fn test_invalid_vue_mounted() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<div @vue:mounted="onMounted"></div>"#, "test.vue");
        assert_eq!(result.error_count, 1);
        insta::assert_debug_snapshot!(result.diagnostics);
    }

    #[test]
    fn test_invalid_vue_updated() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<div @vue:updated="onUpdated"></div>"#, "test.vue");
        assert_eq!(result.error_count, 1);
        insta::assert_debug_snapshot!(result.diagnostics);
    }

    #[test]
    fn test_valid_regular_event() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<div @click="handleClick"></div>"#, "test.vue");
        assert_eq!(result.error_count, 0);
    }

    #[test]
    fn test_valid_custom_event() {
        let linter = create_linter();
        let result = linter.lint_template(
            r#"<MyComponent @custom-event="handler"></MyComponent>"#,
            "test.vue",
        );
        assert_eq!(result.error_count, 0);
    }
}
