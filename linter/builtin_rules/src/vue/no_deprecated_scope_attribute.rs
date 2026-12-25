//! vue/no-deprecated-scope-attribute
//!
//! Disallow the deprecated `scope` attribute on `<template>` (removed in Vue 3).
//!
//! Vue 2.5 deprecated the `scope` attribute on `<template>` in favour of
//! `slot-scope` (and later `v-slot`), and Vue 3 removed it entirely.
//!
//! The rule only inspects `<template scope>`: the `scope` attribute is valid
//! HTML on other elements (notably `<th scope="col">`), so flagging it
//! elsewhere would be a false positive.
//!
//! This mirrors eslint-plugin-vue's `vue/no-deprecated-scope-attribute` and
//! only fires for the default Vue 3 dialect.
//!
//! ## Examples
//!
//! ### Invalid (Vue 3)
//! ```vue
//! <Foo>
//!   <template scope="props">{{ props.msg }}</template>
//! </Foo>
//! ```
//!
//! ### Valid (Vue 3)
//! ```vue
//! <Foo>
//!   <template v-slot="props">{{ props.msg }}</template>
//! </Foo>
//! <table><th scope="col">Name</th></table>
//! ```

use vize_ast::ElementNode;
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::Severity;
use vize_linter_rule::markup::{
    MarkupAttribute, MarkupContext, MarkupElement, MarkupRule, MarkupTraversal,
};
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};
use vize_shared_lib::dialect::VueDialect;

static META: RuleMeta = RuleMeta {
    name: "vue/no-deprecated-scope-attribute",
    description: "Disallow the deprecated `scope` attribute on <template>",
    category: RuleCategory::Essential,
    fixable: false,
    default_severity: Severity::Error,
};

/// Disallow the deprecated `scope` attribute on `<template>`.
pub struct NoDeprecatedScopeAttribute;

impl NoDeprecatedScopeAttribute {
    fn check_attribute(ctx: &mut LintContext<'_>, attribute: &MarkupAttribute<'_>) {
        if attribute.name() != "scope" {
            return;
        }

        ctx.error_at_with_help(
            ctx.t("vue/no-deprecated-scope-attribute.message"),
            attribute.name_range(),
            ctx.t("vue/no-deprecated-scope-attribute.help"),
        );
    }

    fn check_element(ctx: &mut LintContext<'_>, element: &MarkupElement<'_>) {
        if ctx.dialect() != VueDialect::Vue || !element.is_unqualified_tag_exact("template") {
            return;
        }

        element.walk_attributes(&mut |attribute| {
            Self::check_attribute(ctx, &attribute);
        });
    }
}

impl MarkupRule for NoDeprecatedScopeAttribute {
    fn name(&self) -> &'static str {
        META.name
    }

    fn traversal(&self) -> MarkupTraversal {
        MarkupTraversal::Elements
    }

    fn enter_element<'a>(&self, ctx: &mut MarkupContext<'_, 'a>, element: &MarkupElement<'a>) {
        Self::check_element(ctx.lint(), element);
    }
}

impl Rule for NoDeprecatedScopeAttribute {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn as_markup_rule(&self) -> Option<&dyn MarkupRule> {
        Some(self)
    }

    fn enter_element<'a>(&self, ctx: &mut LintContext<'a>, element: &ElementNode<'a>) {
        Self::check_element(ctx, &MarkupElement::new(element));
    }
}

#[cfg(test)]
mod tests {
    use super::NoDeprecatedScopeAttribute;
    use vize_linter::Linter;
    use vize_linter::RuleRegistry;

    fn create_linter() -> Linter {
        let mut registry = RuleRegistry::new();
        registry.register(Box::new(NoDeprecatedScopeAttribute));
        Linter::with_registry(registry)
    }

    #[test]
    fn reports_scope_attribute_on_template() {
        let linter = create_linter();
        let result = linter.lint_template(
            r#"<Foo><template scope="props">x</template></Foo>"#,
            "App.vue",
        );
        assert_eq!(result.error_count, 1);
        assert_eq!(result.diagnostics[0].end - result.diagnostics[0].start, 5);
    }

    #[test]
    fn allows_scope_on_th() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<table><th scope="col">Name</th></table>"#, "App.vue");
        assert_eq!(result.error_count, 0);
    }

    #[test]
    fn allows_v_slot() {
        let linter = create_linter();
        let result = linter.lint_template(
            r#"<Foo><template v-slot="props">x</template></Foo>"#,
            "App.vue",
        );
        assert_eq!(result.error_count, 0);
    }
}
