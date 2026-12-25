//! a11y/form-control-has-label
//!
//! Require form controls to have associated labels.
//!
//! Form controls (`input`, `select`, `textarea`, `meter`, `progress`, and
//! `output`) must have associated labels for screen reader users. This can be
//! via `<label>`, `aria-label`, or `aria-labelledby`. A control with the
//! `hidden` attribute, or `aria-hidden` other than `false`, is not exposed to
//! assistive technology, so it needs no label.
//!
//! Based on eslint-plugin-vuejs-accessibility form-control-has-label rule.

use vize_ast::ElementNode;
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::Severity;
use vize_linter_rule::markup::{MarkupBindingKind, MarkupContext, MarkupElement, MarkupRule};
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};

use vize_linter_rule::a11y_helpers::string_literal_value;
use vize_linter_rule::a11y_markup::has_static_hidden;

static META: RuleMeta = RuleMeta {
    name: "a11y/form-control-has-label",
    description: "Require form controls to have associated labels",
    category: RuleCategory::Accessibility,
    fixable: false,
    default_severity: Severity::Warning,
};

mod native;

/// Require form controls to have associated labels
#[derive(Default)]
pub struct FormControlHasLabel;

impl FormControlHasLabel {
    /// Check if an element is a form control that needs a label
    fn is_form_control(element: &MarkupElement<'_>) -> bool {
        element.is_unqualified_tag_exact("input")
            || element.is_unqualified_tag_exact("select")
            || element.is_unqualified_tag_exact("textarea")
            || element.is_unqualified_tag_exact("meter")
            || element.is_unqualified_tag_exact("progress")
            || element.is_unqualified_tag_exact("output")
    }

    /// Check if the input type doesn't need a label (hidden, submit, etc.)
    fn is_exempt_input_type(element: &MarkupElement<'_>) -> bool {
        if !element.is_unqualified_tag_exact("input") {
            return false;
        }

        let Some(input_type) = Self::get_static_or_bound_literal_attribute_value(element, "type")
        else {
            return false;
        };

        matches!(
            input_type,
            "hidden" | "submit" | "reset" | "button" | "image"
        )
    }

    /// Check if element has aria-label or aria-labelledby
    fn has_aria_label(element: &MarkupElement<'_>) -> bool {
        Self::has_non_empty_static_attribute(element, "aria-label")
            || Self::has_non_empty_static_attribute(element, "aria-labelledby")
            || Self::has_bound_attribute(element, "aria-label")
            || Self::has_bound_attribute(element, "aria-labelledby")
    }

    /// Check if element has an id (potentially used by a label)
    fn has_id(element: &MarkupElement<'_>) -> bool {
        Self::has_non_empty_static_attribute(element, "id")
            || Self::has_bound_attribute(element, "id")
    }

    /// Check if element has a placeholder (weak but sometimes acceptable)
    fn has_placeholder(element: &MarkupElement<'_>) -> bool {
        Self::has_non_empty_static_attribute(element, "placeholder")
    }

    /// A static title, or a Vue binding Vue will actually render.
    ///
    /// JSX `title={title}` stays unlabeled. Vue omits `null`, `undefined`, and
    /// `""`, and keeps every other expression, including an identifier.
    fn has_title(element: &MarkupElement<'_>, template: bool) -> bool {
        Self::has_non_empty_static_attribute(element, "title")
            || (template && Self::has_useful_bound_title(element))
    }

    fn has_useful_bound_title(element: &MarkupElement<'_>) -> bool {
        let mut found = false;
        element.walk_bindings_named("title", &mut |binding| {
            if binding.kind() == MarkupBindingKind::Bind
                && binding.is_static_unqualified_arg_exact("title")
                && binding.expression().is_some_and(useful_accessible_name)
            {
                found = true;
            }
        });
        found
    }

    /// Boolean `aria-hidden`, and any bind other than literal `false`.
    fn aria_hides(element: &MarkupElement<'_>) -> bool {
        let mut hidden = false;
        element.walk_bindings_named("aria-hidden", &mut |binding| {
            let aria = match binding.kind() {
                MarkupBindingKind::Attribute => binding.is_unqualified_arg_exact("aria-hidden"),
                MarkupBindingKind::Bind => binding.is_static_unqualified_arg_exact("aria-hidden"),
                _ => false,
            };
            if !aria || binding_is_literal_false(binding.static_value(), binding.expression()) {
                return;
            }
            hidden = true;
        });
        hidden
    }

    fn has_bound_attribute(element: &MarkupElement<'_>, name: &str) -> bool {
        let mut found = false;
        element.walk_bindings_named(name, &mut |binding| {
            if binding.kind() == MarkupBindingKind::Bind && binding.is_unqualified_arg_exact(name) {
                found = true;
            }
        });
        found
    }

    fn has_non_empty_static_attribute(element: &MarkupElement<'_>, name: &str) -> bool {
        let mut found = false;
        element.walk_bindings_named(name, &mut |binding| {
            if binding.kind() == MarkupBindingKind::Attribute
                && binding.is_unqualified_arg_exact(name)
                && binding
                    .static_value()
                    .is_some_and(|value| !value.trim().is_empty())
            {
                found = true;
            }
        });
        found
    }

    fn get_static_or_bound_literal_attribute_value<'a>(
        element: &MarkupElement<'a>,
        name: &str,
    ) -> Option<&'a str> {
        let mut result = None;
        element.walk_bindings_named(name, &mut |binding| {
            if result.is_some() {
                return;
            }

            if binding.kind() == MarkupBindingKind::Attribute
                && binding.is_unqualified_arg_exact(name)
            {
                result = Some(binding.static_value());
                return;
            }

            if binding.kind() == MarkupBindingKind::Bind
                && binding.is_unqualified_arg_exact(name)
                && let Some(value) = binding.expression().and_then(string_literal_value)
            {
                result = Some(Some(value));
            }
        });
        result.flatten()
    }

    /// `v-bind="attrs"` can supply `id`, `aria-label` or
    /// `aria-labelledby` at runtime, so the label cannot be judged statically (#8961).
    fn has_attribute_spread(element: &MarkupElement<'_>) -> bool {
        let mut found = false;
        element.walk_bindings(&mut |binding| {
            if binding.kind() == MarkupBindingKind::Bind && binding.arg_name().is_none() {
                found = true;
            }
        });
        found
    }

    fn check_element(
        ctx: &mut LintContext<'_>,
        element: &MarkupElement<'_>,
        has_label_ancestor: bool,
        hidden_ancestor: bool,
        template: bool,
    ) {
        if !Self::is_form_control(element) {
            return;
        }

        // Skip inputs that don't need labels, and controls kept out of the
        // accessibility tree by `hidden` or `aria-hidden`.
        if hidden_ancestor
            || Self::aria_hides(element)
            || Self::is_exempt_input_type(element)
            || has_static_hidden(element)
        {
            return;
        }

        // Check for various label methods
        let has_label = Self::has_aria_label(element)
            || Self::has_attribute_spread(element)
            || Self::has_id(element)
            || Self::has_title(element, template)
            || has_label_ancestor;

        if !has_label {
            let help = if Self::has_placeholder(element) {
                ctx.t("a11y/form-control-has-label.help_placeholder")
            } else {
                ctx.t("a11y/form-control-has-label.help")
            };

            ctx.warn_at_with_help(
                ctx.t_fmt(
                    "a11y/form-control-has-label.message",
                    &[("tag", element.tag())],
                ),
                element.range(),
                help,
            );
        }
    }
}

impl MarkupRule for FormControlHasLabel {
    fn name(&self) -> &'static str {
        META.name
    }

    fn traversal(&self) -> vize_linter_rule::markup::MarkupTraversal {
        vize_linter_rule::markup::MarkupTraversal::Elements
    }

    fn enter_element<'a>(&self, ctx: &mut MarkupContext<'_, 'a>, element: &MarkupElement<'a>) {
        let template = ctx.is_template();
        let has_label_ancestor =
            ctx.has_ancestor(|parent| parent.is_unqualified_tag_exact("label"));
        let hidden_ancestor = ctx.has_ancestor(|parent| Self::aria_hides(&parent));
        Self::check_element(
            ctx.lint(),
            element,
            has_label_ancestor,
            hidden_ancestor,
            template,
        );
    }
}

fn useful_accessible_name(value: &str) -> bool {
    let value = value.trim();
    if value.is_empty() || matches!(value, "null" | "undefined") {
        return false;
    }
    string_literal_value(value).is_none_or(|literal| !literal.is_empty())
}

fn binding_is_literal_false(static_value: Option<&str>, expression: Option<&str>) -> bool {
    static_value.is_some_and(|value| value.eq_ignore_ascii_case("false"))
        || expression.is_some_and(|value| {
            let value = value.trim();
            value == "false"
                || string_literal_value(value)
                    .is_some_and(|literal| literal.eq_ignore_ascii_case("false"))
        })
}

impl Rule for FormControlHasLabel {
    fn as_native_template_rule(
        &self,
    ) -> Option<&dyn vize_linter_rule::native::template::NativeTemplateRule> {
        Some(self)
    }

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
        let has_label_ancestor = ctx.has_ancestor(|parent| parent.tag.as_str() == "label");
        // Relief element context has no props, so an ancestor `aria-hidden`
        // is visible only on the markup walk. Vue templates use that walk.
        Self::check_element(
            ctx,
            &MarkupElement::new(element),
            has_label_ancestor,
            false,
            true,
        );
    }
}

#[cfg(test)]
mod tests {
    use super::FormControlHasLabel;
    use vize_compiler_jsx::JsxLang;
    use vize_linter::Linter;
    use vize_linter::RuleRegistry;

    fn create_linter() -> Linter {
        let mut registry = RuleRegistry::new();
        registry.register(Box::new(FormControlHasLabel));
        Linter::with_registry(registry)
    }

    fn assert_template_warnings(source: &str, expected: usize) {
        let result = create_linter().lint_template(source, "test.vue");
        assert_eq!(result.warning_count, expected, "{:?}", result.diagnostics);
    }

    fn assert_jsx_warnings(source: &str, expected: usize) {
        let result = create_linter().lint_jsx(source, "test.jsx", JsxLang::Jsx);
        assert_eq!(result.warning_count, expected, "{:?}", result.diagnostics);
    }

    #[test]
    fn test_valid_with_id() {
        assert_template_warnings(r#"<input type="text" id="name" />"#, 0);
    }

    #[test]
    fn test_valid_with_aria_label() {
        assert_template_warnings(r#"<input type="text" aria-label="Name" />"#, 0);
    }

    #[test]
    fn test_valid_hidden_input() {
        assert_template_warnings(r#"<input type="hidden" value="token" />"#, 0);
    }

    #[test]
    fn test_valid_bound_literal_hidden_input() {
        assert_template_warnings(r#"<input :type="'hidden'" value="token" />"#, 0);
    }

    #[test]
    fn test_valid_submit_button() {
        assert_template_warnings(r#"<input type="submit" value="Submit" />"#, 0);
    }

    #[test]
    fn test_valid_inside_label() {
        assert_template_warnings(r#"<label>Name <input type="text" /></label>"#, 0);
    }

    #[test]
    fn test_valid_inside_label_nested_span() {
        assert_template_warnings(
            r#"<label><span><input type="checkbox" /></span></label>"#,
            0,
        );
    }

    #[test]
    fn hidden_controls_need_no_label() {
        for control in [
            r#"<input hidden type="file" />"#,
            r#"<input hidden="" />"#,
            r#"<input hidden="HIDDEN" type="text" />"#,
            r#"<select hidden><option>A</option></select>"#,
            r#"<textarea hidden></textarea>"#,
        ] {
            assert_template_warnings(control, 0);
        }
    }

    #[test]
    fn controls_that_can_be_shown_still_need_a_label() {
        for control in [
            r#"<input :hidden="collapsed" type="text" />"#,
            r#"<input hidden :hidden="false" type="text" />"#,
            r#"<input hidden="until-found" type="text" />"#,
        ] {
            assert_template_warnings(control, 1);
        }
    }

    #[test]
    fn test_valid_jsx_hidden_input() {
        assert_jsx_warnings(r#"const Field = () => <input hidden type="file" />;"#, 0);
    }

    #[test]
    fn test_invalid_no_label() {
        assert_template_warnings(r#"<input type="text" />"#, 1);
    }

    #[test]
    fn test_invalid_select_no_label() {
        assert_template_warnings(r#"<select><option>A</option></select>"#, 1);
    }

    #[test]
    fn test_invalid_textarea_no_label() {
        assert_template_warnings(r#"<textarea></textarea>"#, 1);
    }

    #[test]
    fn test_valid_jsx_with_id() {
        assert_jsx_warnings(r#"const Field = () => <input type="text" id="name" />;"#, 0);
    }

    #[test]
    fn test_valid_jsx_with_bound_aria_label() {
        assert_jsx_warnings(
            r#"const Field = () => <input type="text" aria-label={label} />;"#,
            0,
        );
    }

    #[test]
    fn test_valid_jsx_bound_literal_hidden_input() {
        assert_jsx_warnings(
            r#"const Field = () => <input type={'hidden'} value={token} />;"#,
            0,
        );
    }

    #[test]
    fn test_valid_jsx_inside_label_nested_span() {
        assert_jsx_warnings(
            r#"const Field = () => <label><span><input type="checkbox" /></span></label>;"#,
            0,
        );
    }

    #[test]
    fn test_invalid_jsx_no_label() {
        assert_jsx_warnings(r#"const Field = () => <input type="text" />;"#, 1);
    }

    #[test]
    fn test_invalid_jsx_dynamic_title_is_not_label() {
        assert_jsx_warnings(
            r#"const Field = () => <input type="text" title={title} />;"#,
            1,
        );
    }

    #[test]
    fn third_party_shapes_follow_vue_rendering() {
        let cases = [
            (r#"<input />"#, 1),
            (r#"<input v-model="value" />"#, 1),
            (r#"<input :title="label" />"#, 0),
            (r#"<textarea :title="label"></textarea>"#, 0),
            (r#"<select :title="label"></select>"#, 0),
            (r#"<input :title="undefined" />"#, 1),
            (r#"<input :title="''" />"#, 1),
            (r#"<input v-bind="attrs" />"#, 0),
            (r#"<input hidden />"#, 0),
            (r#"<input aria-hidden="true" />"#, 0),
            (r#"<input aria-hidden />"#, 0),
            (r#"<div aria-hidden="true"><input /></div>"#, 0),
            (r#"<span :aria-hidden="hidden"><input /></span>"#, 0),
            (r#"<input :aria-hidden="show" />"#, 0),
            (r#"<input :aria-hidden="false" />"#, 1),
            (r#"<meter></meter>"#, 1),
            (r#"<progress></progress>"#, 1),
            (r#"<output>1</output>"#, 1),
            (r#"<label><meter></meter></label>"#, 0),
            (r#"<label><output>1</output></label>"#, 0),
        ];
        for (source, expected) in cases {
            assert_template_warnings(source, expected);
        }
    }
}
