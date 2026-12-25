//! vue/no-lone-template
//!
//! Disallow unnecessary `<template>` elements.
//!
//! ## Examples
//!
//! ### Invalid
//! ```vue
//! <template>
//!   <div>content</div>
//! </template>
//! ```
//!
//! ### Valid
//! ```vue
//! <template v-if="condition">
//!   <div>content</div>
//! </template>
//! <template v-for="item in items">
//!   <div>{{ item }}</div>
//! </template>
//! <template #header>
//!   <div>Header</div>
//! </template>
//! ```

use vize_ast::{ElementNode, ExpressionNode, PropNode};
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::Severity;
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};

static META: RuleMeta = RuleMeta {
    name: "vue/no-lone-template",
    description: "Disallow unnecessary `<template>` elements",
    category: RuleCategory::Recommended,
    fixable: false,
    default_severity: Severity::Warning,
};

/// No lone template rule
#[derive(Default)]
pub struct NoLoneTemplate {
    /// Accept a `<template>` that has an `id` or a `ref`, as upstream's `ignoreAccessible`.
    pub ignore_accessible: bool,
}

impl NoLoneTemplate {
    /// Check if the template has a valid directive that justifies its existence
    fn has_valid_directive(element: &ElementNode) -> bool {
        for prop in &element.props {
            match prop {
                PropNode::Directive(dir)
                    if matches!(
                        dir.name,
                        "if" | "else-if" | "else" | "for" | "slot" | "slot-scope" | "scope"
                    ) =>
                {
                    return true;
                }
                PropNode::Directive(dir)
                    if dir.name == "bind" && Self::is_static_slot_arg(&dir.arg) =>
                {
                    return true;
                }
                PropNode::Attribute(attr)
                    if matches!(attr.name, "slot" | "slot-scope" | "scope") =>
                {
                    return true;
                }
                _ => {}
            }
        }
        false
    }

    /// Whether a static or statically bound `id` or `ref` names the template.
    fn is_accessible(element: &ElementNode) -> bool {
        element.props.iter().any(|prop| match prop {
            PropNode::Attribute(attr) => matches!(attr.name, "id" | "ref"),
            PropNode::Directive(dir) if dir.name == "bind" => matches!(
                &dir.arg,
                Some(ExpressionNode::Simple(simple))
                    if simple.is_static && matches!(simple.content, "id" | "ref")
            ),
            _ => false,
        })
    }

    fn is_static_slot_arg(arg: &Option<ExpressionNode<'_>>) -> bool {
        matches!(
            arg,
            Some(ExpressionNode::Simple(simple)) if simple.is_static && simple.content == "slot"
        )
    }
}

impl Rule for NoLoneTemplate {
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

        if !Self::has_valid_directive(element)
            && !(self.ignore_accessible && Self::is_accessible(element))
        {
            ctx.warn_with_help(
                ctx.t("vue/no-lone-template.message"),
                &element.loc,
                ctx.t("vue/no-lone-template.help"),
            );
        }
    }
}

#[cfg(test)]
mod tests {
    use super::NoLoneTemplate;
    use vize_linter::Linter;
    use vize_linter::RuleRegistry;

    fn create_linter() -> Linter {
        let mut registry = RuleRegistry::new();
        registry.register(Box::new(NoLoneTemplate::default()));
        Linter::with_registry(registry)
    }

    #[test]
    fn ignore_accessible_accepts_only_static_id_and_ref_names() {
        let mut registry = RuleRegistry::new();
        registry.register(Box::new(NoLoneTemplate {
            ignore_accessible: true,
        }));
        let configured = Linter::with_registry(registry);
        let default = create_linter();
        for source in [
            r#"<div><template id="a"><span /></template></div>"#,
            r#"<div><template ref="a"><span /></template></div>"#,
            r#"<div><template :id="a"><span /></template></div>"#,
            r#"<div><template v-bind:ref="a"><span /></template></div>"#,
        ] {
            assert_eq!(
                configured.lint_template(source, "test.vue").warning_count,
                0,
                "{source}"
            );
            assert_eq!(
                default.lint_template(source, "test.vue").warning_count,
                1,
                "{source}"
            );
        }
        for source in [
            r#"<div><template :[id]="a"><span /></template></div>"#,
            r#"<div><template class="a"><span /></template></div>"#,
            r#"<div><template data-id="a"><span /></template></div>"#,
        ] {
            assert_eq!(
                configured.lint_template(source, "test.vue").warning_count,
                1,
                "{source}"
            );
        }
    }

    #[test]
    fn test_valid_with_v_if() {
        let linter = create_linter();
        let result = linter.lint_template(
            r#"<div><template v-if="show"><span>Hi</span></template></div>"#,
            "test.vue",
        );
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_valid_with_v_for() {
        let linter = create_linter();
        let result = linter.lint_template(
            r#"<div><template v-for="item in items" :key="item"><span>{{ item }}</span></template></div>"#,
            "test.vue",
        );
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_valid_with_slot() {
        let linter = create_linter();
        let result = linter.lint_template(
            r#"<MyComponent><template #header><h1>Title</h1></template></MyComponent>"#,
            "test.vue",
        );
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_valid_with_legacy_slot_attributes() {
        let linter = create_linter();
        for source in [
            r#"<MyComponent><template slot="header"><h1>Title</h1></template></MyComponent>"#,
            r#"<MyComponent><template slot-scope="props">{{ props.title }}</template></MyComponent>"#,
            r#"<MyComponent><template scope="props">{{ props.title }}</template></MyComponent>"#,
            r#"<MyComponent><template v-bind:slot="name"><h1>Title</h1></template></MyComponent>"#,
            r#"<MyComponent><template :slot="name"><h1>Title</h1></template></MyComponent>"#,
        ] {
            let result = linter.lint_template(source, "test.vue");
            assert_eq!(result.warning_count, 0, "{source}");
        }
    }

    #[test]
    fn test_invalid_dynamic_bound_slot() {
        let linter = create_linter();
        let result = linter.lint_template(
            r#"<MyComponent><template v-bind:[slot]="name"><h1>Title</h1></template></MyComponent>"#,
            "test.vue",
        );
        assert_eq!(result.warning_count, 1);
    }

    #[test]
    fn test_invalid_lone_template() {
        let linter = create_linter();
        let result = linter.lint_template(
            r#"<div><template><span>Hi</span></template></div>"#,
            "test.vue",
        );
        assert_eq!(result.warning_count, 1);
    }

    #[test]
    fn test_invalid_lone_template_at_fragment_root() {
        let result = create_linter().lint_template(
            r#"<template><svg aria-hidden="true" /></template>"#,
            "test.vue",
        );
        assert_eq!(result.warning_count, 1, "{:?}", result.diagnostics);
    }
}
