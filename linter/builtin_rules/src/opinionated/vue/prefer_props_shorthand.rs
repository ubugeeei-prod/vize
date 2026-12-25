//! vue/prefer-props-shorthand
//!
//! Recommend same-name binding shorthand on components and native elements.
//!
//! Vue 3.4+ supports shorthand syntax where `:foo="foo"` can be written as just `:foo`.
//! This makes the template more concise and easier to read.
//!
//! ## Examples
//!
//! ### Invalid
//! ```vue
//! <MyComponent :foo="foo" />
//! <MyComponent :user-name="userName" />
//! <MyComponent :count="count" :name="name" />
//! <span :style="style" />
//! <div :aria-label="ariaLabel" />
//! ```
//!
//! ### Valid
//! ```vue
//! <!-- Shorthand syntax (Vue 3.4+) -->
//! <MyComponent :foo />
//! <MyComponent :user-name />
//! <MyComponent :count :name />
//! <span :style />
//! <div :aria-label />
//!
//! <!-- Different names are fine -->
//! <MyComponent :foo="bar" />
//! <MyComponent :count="totalCount" />
//! ```

use vize_ast::ElementNode;
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::{LintDiagnostic, Severity};
use vize_linter_rule::markup::{
    MarkupBinding, MarkupContext, MarkupElement, MarkupRule, MarkupTraversal, SameNameSpelling,
};
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};

use super::v_bind_style::{self, same_name_shorthand_fix};

static META: RuleMeta = RuleMeta {
    name: "vue/prefer-props-shorthand",
    description: "Recommend shorthand syntax for props (Vue 3.4+)",
    category: RuleCategory::Recommended,
    fixable: true,
    default_severity: Severity::Warning,
};

/// Prefer props shorthand rule
#[derive(Default)]
pub struct PreferPropsShorthand;

impl PreferPropsShorthand {
    /// The rule for a project whose `vue/v-bind-style` carries an explicit
    /// `sameNameShorthand` policy: it stays quiet wherever that rule runs, so
    /// one binding gets one report and one fix.
    pub fn deferring_to_v_bind_style() -> Box<dyn Rule> {
        Box::new(DeferringToVBindStyle)
    }

    fn check_binding(ctx: &mut LintContext<'_>, binding: &MarkupBinding<'_>) {
        if binding
            .same_name_binding_written(SameNameSpelling::Explicit)
            .is_none()
        {
            return;
        }

        let range = binding.range();
        let mut diagnostic = LintDiagnostic::warn(
            ctx.current_rule,
            ctx.t("vue/prefer-props-shorthand.message"),
            range.start,
            range.end,
        );
        let help = ctx.t("vue/prefer-props-shorthand.help");
        if let Some(help) = ctx.help_level().process(help.as_ref()) {
            diagnostic = diagnostic.with_help(help);
        }
        if let Some(fix) = same_name_shorthand_fix(ctx.source, range.start, range.end) {
            diagnostic = diagnostic.with_fix(fix);
        }
        ctx.report(diagnostic);
    }
}

impl MarkupRule for PreferPropsShorthand {
    fn name(&self) -> &'static str {
        META.name
    }

    fn traversal(&self) -> MarkupTraversal {
        MarkupTraversal::Bindings
    }

    fn enter_binding<'a>(
        &self,
        ctx: &mut MarkupContext<'_, 'a>,
        _element: &MarkupElement<'a>,
        binding: &MarkupBinding<'a>,
    ) {
        if ctx.is_template() {
            Self::check_binding(ctx.lint(), binding);
        }
    }
}

impl Rule for PreferPropsShorthand {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn as_markup_rule(&self) -> Option<&dyn MarkupRule> {
        Some(self)
    }

    fn jsx_needs_lowering(&self) -> bool {
        true
    }

    fn enter_element<'a>(&self, ctx: &mut LintContext<'a>, element: &ElementNode<'a>) {
        MarkupElement::new(element)
            .walk_bindings(&mut |binding| Self::check_binding(ctx, &binding));
    }
}

/// [`PreferPropsShorthand`] behind `vue/v-bind-style`: the same rule, run only
/// where `vue/v-bind-style` does not. It is a separate object so the default
/// rule carries no trace of the option.
struct DeferringToVBindStyle;

impl MarkupRule for DeferringToVBindStyle {
    fn name(&self) -> &'static str {
        META.name
    }

    fn traversal(&self) -> MarkupTraversal {
        MarkupTraversal::Bindings
    }

    fn enter_binding<'a>(
        &self,
        ctx: &mut MarkupContext<'_, 'a>,
        element: &MarkupElement<'a>,
        binding: &MarkupBinding<'a>,
    ) {
        if !ctx.lint().is_rule_enabled(v_bind_style::rule_name()) {
            MarkupRule::enter_binding(&PreferPropsShorthand, ctx, element, binding);
        }
    }
}

impl Rule for DeferringToVBindStyle {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn as_markup_rule(&self) -> Option<&dyn MarkupRule> {
        Some(self)
    }

    fn jsx_needs_lowering(&self) -> bool {
        true
    }

    fn enter_element<'a>(&self, ctx: &mut LintContext<'a>, element: &ElementNode<'a>) {
        if !ctx.is_rule_enabled(v_bind_style::rule_name()) {
            Rule::enter_element(&PreferPropsShorthand, ctx, element);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::PreferPropsShorthand;
    use vize_linter::Linter;
    use vize_linter::RuleRegistry;
    use vize_shared_lib::config::VueVersion;

    fn create_linter() -> Linter {
        let mut registry = RuleRegistry::new();
        registry.register(Box::new(PreferPropsShorthand));
        Linter::with_registry(registry)
    }

    #[test]
    fn test_valid_shorthand() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<MyComponent :foo />"#, "test.vue");
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_valid_different_names() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<MyComponent :foo="bar" />"#, "test.vue");
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_invalid_same_name() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<MyComponent :foo="foo" />"#, "test.vue");
        assert_eq!(result.warning_count, 1);
        insta::assert_debug_snapshot!(result.diagnostics);
    }

    #[test]
    fn test_vue2_compatibility_disables_vue34_shorthand() {
        let linter = create_linter().with_vue_version(Some(VueVersion::V2_7));
        let result = linter.lint_template(r#"<MyComponent :foo="foo" />"#, "test.vue");
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn same_name_binding_emits_a_shorthand_fix() {
        let linter = create_linter();
        let source = r#"<MyComponent :foo="foo" />"#;
        let result = linter.lint_template(source, "test.vue");
        let fix = result.diagnostics[0].fix.as_ref().expect("shorthand fix");
        assert_eq!(fix.apply(source), r#"<MyComponent :foo />"#);

        let source = r#"<UserAvatar :user-name="userName" />"#;
        let result = linter.lint_template(source, "UserCard.vue");
        let fix = result.diagnostics[0].fix.as_ref().expect("shorthand fix");
        assert_eq!(fix.apply(source), r#"<UserAvatar :user-name />"#);
    }

    #[test]
    fn test_invalid_kebab_camel_match() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<MyComponent :user-name="userName" />"#, "test.vue");
        assert_eq!(result.warning_count, 1);
    }

    #[test]
    fn test_valid_expression() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<MyComponent :foo="foo + bar" />"#, "test.vue");
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn same_name_bindings_apply_to_every_element_kind() {
        let linter = create_linter();
        for (source, expected) in [
            (r#"<span :style="style" />"#, r#"<span :style />"#),
            (
                r#"<div :aria-label="ariaLabel" />"#,
                r#"<div :aria-label />"#,
            ),
            (
                r#"<my-element :value="value" />"#,
                r#"<my-element :value />"#,
            ),
            (r#"<child :items="items" />"#, r#"<child :items />"#),
            (r#"<svg :view-box="viewBox" />"#, r#"<svg :view-box />"#),
        ] {
            let result = linter.lint_template(source, "test.vue");
            assert_eq!(result.warning_count, 1, "{source}");
            let fix = result.diagnostics[0].fix.as_ref().expect("shorthand fix");
            assert_eq!(fix.apply(source), expected);
            assert_eq!(linter.lint_template(expected, "test.vue").warning_count, 0);
        }
    }

    #[test]
    fn native_binding_controls_remain_unchanged() {
        let linter = create_linter();
        for source in [
            r#"<span :style />"#,
            r#"<span :style="otherStyle" />"#,
            r#"<div :aria-label="getLabel()" />"#,
            r#"<div :[label]="label" />"#,
            r#"<MyComponent :[foo]="foo" />"#,
        ] {
            assert_eq!(
                linter.lint_template(source, "test.vue").warning_count,
                0,
                "{source}"
            );
        }
        let linter = linter.with_vue_version(Some(VueVersion::V2_7));
        assert_eq!(
            linter
                .lint_template(r#"<span :style="style" />"#, "test.vue")
                .warning_count,
            0
        );
    }

    #[test]
    fn community_same_name_sfc_reports_and_fixes_all_three_bindings() {
        let linter = create_linter();
        let source = include_str!("../../../../core/tests/fixtures/same-name-native.vue");
        let result = linter.lint_sfc(source, "SameName.vue");
        assert_eq!(result.warning_count, 3);
        let mut fixed = vize_shared_lib::String::from(source);
        for diagnostic in result.diagnostics.iter().rev() {
            fixed = diagnostic
                .fix
                .as_ref()
                .expect("shorthand fix")
                .apply(&fixed);
        }
        assert_eq!(
            fixed,
            source
                .replace(":items=\"items\"", ":items")
                .replace(":style=\"style\"", ":style")
                .replace(":aria-label=\"ariaLabel\"", ":aria-label")
        );
        assert_eq!(linter.lint_sfc(&fixed, "SameName.vue").warning_count, 0);
    }

    #[test]
    fn test_camelize() {
        // Test via vize_shared_lib::camelize (used internally by names_match)
        use vize_shared_lib::camelize;
        assert_eq!(camelize("user-name").as_str(), "userName");
        assert_eq!(camelize("foo-bar-baz").as_str(), "fooBarBaz");
        assert_eq!(camelize("simple").as_str(), "simple");
    }
}
