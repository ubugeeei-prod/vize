//! vapor/no-inline-template
//!
//! Disallow inline-template attribute (deprecated in Vue 3).
//!
//! The inline-template attribute was deprecated in Vue 3 and is not
//! supported in Vapor mode. Use slots or separate component files instead.
//!
//! ## Examples
//!
//! ### Invalid
//! ```vue
//! <my-component inline-template>
//!   <div>Content</div>
//! </my-component>
//! ```
//!
//! ### Valid
//! ```vue
//! <my-component>
//!   <template #default>
//!     <div>Content</div>
//!   </template>
//! </my-component>
//! ```

use vize_ast::ElementNode;
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::Severity;
use vize_linter_rule::markup::{
    MarkupBindingKind, MarkupContext, MarkupElement, MarkupRule, MarkupTraversal,
};
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};

mod native;

static META: RuleMeta = RuleMeta {
    name: "vapor/no-inline-template",
    description: "Disallow deprecated inline-template attribute",
    category: RuleCategory::Vapor,
    fixable: false,
    default_severity: Severity::Error,
};

/// Disallow inline-template
pub struct NoInlineTemplate;

impl NoInlineTemplate {
    fn check(ctx: &mut LintContext<'_>, element: &MarkupElement<'_>) {
        element.walk_bindings(&mut |binding| {
            if binding.kind() == MarkupBindingKind::Attribute
                && binding.is_unqualified_arg_eq_ignore_ascii_case("inline-template")
            {
                ctx.error_at_with_help(
                    ctx.t("vapor/no-inline-template.message"),
                    binding.range(),
                    ctx.t("vapor/no-inline-template.help"),
                );
            }
        });
    }
}

impl MarkupRule for NoInlineTemplate {
    fn name(&self) -> &'static str {
        META.name
    }

    fn traversal(&self) -> MarkupTraversal {
        MarkupTraversal::Elements
    }

    fn enter_element<'a>(&self, ctx: &mut MarkupContext<'_, 'a>, element: &MarkupElement<'a>) {
        if !ctx.is_jsx_attribute_value() {
            Self::check(ctx.lint(), element);
        }
    }
}

impl Rule for NoInlineTemplate {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn template_hooks(&self) -> vize_linter_rule::rule::RuleHooks {
        vize_linter_rule::rule::RuleHooks::ELEMENT
    }

    fn as_markup_rule(&self) -> Option<&dyn MarkupRule> {
        Some(self)
    }

    fn jsx_needs_lowering(&self) -> bool {
        // Keep the legacy lane's lowering-only parser diagnostic admission.
        true
    }

    fn as_native_template_rule(
        &self,
    ) -> Option<&dyn vize_linter_rule::native::template::NativeTemplateRule> {
        Some(self)
    }

    fn enter_element<'a>(&self, ctx: &mut LintContext<'a>, element: &ElementNode<'a>) {
        Self::check(ctx, &MarkupElement::new(element));
    }
}

#[cfg(test)]
mod tests {
    use super::NoInlineTemplate;
    use vize_linter::Linter;
    use vize_linter::RuleRegistry;

    fn create_linter() -> Linter {
        let mut registry = RuleRegistry::new();
        registry.register(Box::new(NoInlineTemplate));
        Linter::with_registry(registry)
    }

    #[test]
    fn test_invalid_inline_template() {
        let linter = create_linter();
        let result = linter.lint_template(
            r#"<MyComponent inline-template><div>Content</div></MyComponent>"#,
            "test.vue",
        );
        assert_eq!(result.error_count, 1);
        insta::assert_debug_snapshot!(result.diagnostics);
    }

    #[test]
    fn test_valid_slot() {
        let linter = create_linter();
        let result = linter.lint_template(
            r#"<MyComponent><template #default><div>Content</div></template></MyComponent>"#,
            "test.vue",
        );
        assert_eq!(result.error_count, 0);
    }

    #[test]
    fn test_valid_regular_component() {
        let linter = create_linter();
        let result =
            linter.lint_template(r#"<MyComponent :prop="value"></MyComponent>"#, "test.vue");
        assert_eq!(result.error_count, 0);
    }
}
