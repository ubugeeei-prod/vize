//! vue/no-useless-template-attributes
//!
//! Disallow useless attribute on `<template>`.
//!
//! `<template>` tags are not rendered to the DOM and only accept structural
//! directives (v-if, v-else-if, v-else, v-for, v-slot). All other attributes
//! and directives are silently ignored by Vue.
//!
//! ## Examples
//!
//! ### Invalid
//! ```vue
//! <template v-if="show" class="foo"><div /></template>
//! <template v-for="item in items" id="bar"><div /></template>
//! <template v-slot:header ref="tmpl"><div /></template>
//! ```
//!
//! ### Valid
//! ```vue
//! <template v-if="show"><div /></template>
//! <template v-for="item in items" :key="item"><div /></template>
//! <template v-slot:header><div /></template>
//! ```

use vize_ast::{ElementNode, PropNode};
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::Severity;
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};
use vize_shared_lib::ToCompactString;
use vize_shared_lib::cstr;

static META: RuleMeta = RuleMeta {
    name: "vue/no-useless-template-attributes",
    description: "Disallow useless attributes on `<template>` elements",
    category: RuleCategory::Essential,
    fixable: false,
    default_severity: Severity::Error,
};

#[derive(Default)]
/// Implements the `vue/no-useless-template-attributes` lint rule.
pub struct NoUselessTemplateAttributes;

/// Structural directives that are valid on `<template>`. `scope` and
/// `slot-scope` are retained for Vue 2 migration projects.
const STRUCTURAL_DIRECTIVES: &[&str] = &[
    "if",
    "else-if",
    "else",
    "for",
    "slot",
    "scope",
    "slot-scope",
];

impl NoUselessTemplateAttributes {
    /// Check if a template has a structural directive (which justifies its existence)
    fn has_structural_directive(element: &ElementNode) -> bool {
        for prop in &element.props {
            match prop {
                PropNode::Directive(dir) if STRUCTURAL_DIRECTIVES.contains(&dir.name) => {
                    return true;
                }
                PropNode::Attribute(attr)
                    if matches!(attr.name, "slot" | "scope" | "slot-scope") =>
                {
                    return true;
                }
                _ => {}
            }
        }
        false
    }

    /// Check if a directive/attribute is allowed on `<template>`
    fn is_allowed_on_template(prop: &PropNode) -> bool {
        match prop {
            PropNode::Directive(dir) => {
                let name = dir.name;
                // Structural directives and key binding are allowed
                if STRUCTURAL_DIRECTIVES.contains(&name) {
                    return true;
                }
                // :key is allowed on v-for templates
                if name == "bind"
                    && let Some(vize_ast::ExpressionNode::Simple(arg)) = &dir.arg
                    && arg.is_static
                    && arg.content == "key"
                {
                    return true;
                }
                false
            }
            PropNode::Attribute(attr) => {
                // Vue 2 slot syntax is represented as plain attributes by the
                // template parser, not directives.
                matches!(attr.name, "key" | "slot" | "scope" | "slot-scope")
            }
        }
    }
}

impl Rule for NoUselessTemplateAttributes {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn template_hooks(&self) -> vize_linter_rule::rule::RuleHooks {
        vize_linter_rule::rule::RuleHooks::ELEMENT
    }

    fn enter_element<'a>(&self, ctx: &mut LintContext<'a>, element: &ElementNode<'a>) {
        if element.tag != "template" {
            return;
        }

        // Only report if the template has a structural directive
        // (templates without structural directives are handled by no-lone-template)
        if !Self::has_structural_directive(element) {
            return;
        }

        for prop in &element.props {
            if !Self::is_allowed_on_template(prop) {
                let attr_name = match prop {
                    PropNode::Attribute(attr) => attr.name.to_compact_string(),
                    PropNode::Directive(dir) => {
                        if let Some(raw) = &dir.raw_name {
                            raw.to_compact_string()
                        } else {
                            cstr!("v-{}", dir.name)
                        }
                    }
                };
                ctx.error_with_help(
                    ctx.t_fmt(
                        "vue/no-useless-template-attributes.message",
                        &[("attr", &attr_name)],
                    ),
                    prop.loc(),
                    ctx.t("vue/no-useless-template-attributes.help"),
                );
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::NoUselessTemplateAttributes;
    use vize_linter::Linter;
    use vize_linter::RuleRegistry;

    fn create_linter() -> Linter {
        let mut registry = RuleRegistry::new();
        registry.register(Box::new(NoUselessTemplateAttributes));
        Linter::with_registry(registry)
    }

    #[test]
    fn test_valid_v_if_only() {
        let linter = create_linter();
        let result = linter.lint_template(
            r#"<div><template v-if="show"><span>Hi</span></template></div>"#,
            "test.vue",
        );
        assert_eq!(result.error_count, 0);
    }

    #[test]
    fn test_valid_v_for_with_key() {
        let linter = create_linter();
        let result = linter.lint_template(
            r#"<div><template v-for="item in items" :key="item"><span /></template></div>"#,
            "test.vue",
        );
        assert_eq!(result.error_count, 0);
    }

    #[test]
    fn test_valid_v_slot() {
        let linter = create_linter();
        let result = linter.lint_template(
            r#"<MyComponent><template v-slot:header><h1>Title</h1></template></MyComponent>"#,
            "test.vue",
        );
        assert_eq!(result.error_count, 0);
    }

    #[test]
    fn test_valid_vue_2_slot_syntax() {
        let linter = create_linter();
        for template in [
            r#"<MyComponent><template slot="header"><h1 /></template></MyComponent>"#,
            r#"<MyComponent><template slot-scope="props"><h1 /></template></MyComponent>"#,
            r#"<MyComponent><template scope="props"><h1 /></template></MyComponent>"#,
            r#"<MyComponent><template v-if="ok" slot-scope="props"><h1 /></template></MyComponent>"#,
        ] {
            let result = linter.lint_template(template, "test.vue");
            assert_eq!(
                result.error_count, 0,
                "{template}: {:?}",
                result.diagnostics
            );
        }
    }

    #[test]
    fn reports_non_slot_attributes_on_a_vue_2_slot_template() {
        let result = create_linter().lint_template(
            r#"<MyComponent><template class="expand" slot="details"><div /></template></MyComponent>"#,
            "test.vue",
        );
        assert_eq!(result.error_count, 1, "{:?}", result.diagnostics);
    }

    #[test]
    fn test_invalid_class_on_template() {
        let linter = create_linter();
        let result = linter.lint_template(
            r#"<div><template v-if="show" class="foo"><span>Hi</span></template></div>"#,
            "test.vue",
        );
        assert_eq!(result.error_count, 1);
    }

    #[test]
    fn test_invalid_id_on_template() {
        let linter = create_linter();
        let result = linter.lint_template(
            r#"<div><template v-for="item in items" id="bar"><span /></template></div>"#,
            "test.vue",
        );
        assert_eq!(result.error_count, 1);
    }

    #[test]
    fn reports_attributes_on_a_top_level_template_element() {
        let result = create_linter().lint_template(
            r#"<template v-if="show" class="foo"><span /></template>"#,
            "test.vue",
        );
        assert_eq!(result.error_count, 1, "{:?}", result.diagnostics);
    }

    #[test]
    fn reports_both_direct_and_nested_template_attributes_in_an_sfc() {
        let result = create_linter().lint_sfc(
            r#"<script setup>const on = true</script>
<template>
  <template v-if="on" class="direct"><div /></template>
  <section><template v-if="on" id="nested"><p /></template></section>
</template>"#,
            "test.vue",
        );
        assert_eq!(result.error_count, 2, "{:?}", result.diagnostics);
    }

    #[test]
    fn dynamic_argument_named_key_is_still_useless() {
        let result = create_linter().lint_template(
            r#"<div><template v-if="show" :[key]="value"><p /></template></div>"#,
            "test.vue",
        );
        assert_eq!(result.error_count, 1, "{:?}", result.diagnostics);
    }
}
