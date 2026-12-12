//! vue/no-use-v-if-with-v-for
//!
//! Disallow using `v-if` on the same element that has `v-for`.
//!
//! When v-if and v-for are on the same element, v-if has higher priority.
//! This means the v-if condition won't have access to variables from v-for.
//! This is confusing and often not what developers intend.
//!
//! ## Examples
//!
//! ### Invalid
//! ```vue
//! <li v-for="item in items" v-if="item.active">{{ item }}</li>
//! ```
//!
//! ### Valid
//! ```vue
//! <!-- Use computed property to filter -->
//! <li v-for="item in activeItems" :key="item.id">{{ item }}</li>
//!
//! <!-- Or wrap with template -->
//! <template v-for="item in items" :key="item.id">
//!   <li v-if="item.active">{{ item }}</li>
//! </template>
//! ```

use crate::context::LintContext;
use crate::diagnostic::{LintDiagnostic, Severity};
use crate::rule::{Rule, RuleCategory, RuleMeta};
use crate::visitor::parse_v_for_variables;
use vize_croquis::drawer::extract_identifier_refs_retained_only;
use vize_relief::{ElementNode, ExpressionNode, PropNode};

static META: RuleMeta = RuleMeta {
    name: "vue/no-use-v-if-with-v-for",
    description: "Disallow using `v-if` on the same element as `v-for`",
    category: RuleCategory::Essential,
    fixable: false,
    default_severity: Severity::Warning,
};

/// Disallow using v-if with v-for on the same element
pub struct NoUseVIfWithVFor;

pub(crate) struct ConfiguredNoUseVIfWithVFor {
    allow_using_iteration_var: bool,
}

impl NoUseVIfWithVFor {
    pub(crate) fn configured(allow_using_iteration_var: bool) -> ConfiguredNoUseVIfWithVFor {
        ConfiguredNoUseVIfWithVFor {
            allow_using_iteration_var,
        }
    }
}

fn check_element<'a>(
    ctx: &mut LintContext<'a>,
    element: &ElementNode<'a>,
    allow_using_iteration_var: bool,
) {
    let mut v_if_info = None;
    let mut v_for_info = None;

    // Collect v-if and v-for info
    for prop in element.props.iter() {
        if let PropNode::Directive(dir) = prop {
            match dir.name {
                "if" => {
                    v_if_info = Some((dir.loc.clone(), dir.exp.as_ref()));
                }
                "for" => {
                    v_for_info = Some((dir.loc.clone(), dir.exp.as_ref()));
                }
                _ => {}
            }
        }
    }

    // Check if both exist
    if let (Some((v_if_loc, v_if_exp)), Some((v_for_loc, v_for_exp))) = (v_if_info, v_for_info) {
        let aliases = v_for_exp.map(parse_v_for_variables).unwrap_or_default();
        // Only a free value reference can refer to an iteration alias: a
        // shadowing callback parameter, property key or literal is not one.
        // Refuse an incomplete expression rather than granting the exception.
        let v_if_uses_v_for_var = !aliases.is_empty()
            && v_if_exp
                .and_then(|expression| match expression {
                    ExpressionNode::Simple(simple) => {
                        let retained = simple.js_ast?.as_expression()?;
                        extract_identifier_refs_retained_only(simple.content, &retained)
                    }
                    ExpressionNode::Compound(_) => None,
                })
                .is_some_and(|references| {
                    references
                        .iter()
                        .any(|reference| aliases.contains(&reference.name))
                });

        if allow_using_iteration_var && v_if_uses_v_for_var {
            return;
        }

        let message = if v_if_uses_v_for_var {
            ctx.t("vue/no-use-v-if-with-v-for.message_perf")
        } else {
            ctx.t("vue/no-use-v-if-with-v-for.message_access")
        };

        let help = ctx.t("vue/no-use-v-if-with-v-for.help");

        let diagnostic = LintDiagnostic::warn(
            META.name,
            message.as_ref(),
            v_if_loc.span.start,
            v_if_loc.span.end,
        )
        .with_help(help.as_ref())
        .with_label("v-for is here", v_for_loc.span.start, v_for_loc.span.end);

        ctx.report(diagnostic);
    }
}

impl Rule for NoUseVIfWithVFor {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn template_hooks(&self) -> crate::rule::RuleHooks {
        crate::rule::RuleHooks::ELEMENT
    }

    fn enter_element<'a>(&self, ctx: &mut LintContext<'a>, element: &ElementNode<'a>) {
        check_element(ctx, element, false);
    }
}

impl Rule for ConfiguredNoUseVIfWithVFor {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn template_hooks(&self) -> crate::rule::RuleHooks {
        crate::rule::RuleHooks::ELEMENT
    }

    fn enter_element<'a>(&self, ctx: &mut LintContext<'a>, element: &ElementNode<'a>) {
        check_element(ctx, element, self.allow_using_iteration_var);
    }
}

#[cfg(test)]
mod tests {
    use super::NoUseVIfWithVFor;
    use crate::linter::Linter;
    use crate::rule::RuleRegistry;

    fn create_linter() -> Linter {
        let mut registry = RuleRegistry::new();
        registry.register(Box::new(NoUseVIfWithVFor));
        Linter::with_registry(registry)
    }

    fn create_configured_linter(allow_using_iteration_var: bool) -> Linter {
        let mut registry = RuleRegistry::new();
        registry.register(Box::new(NoUseVIfWithVFor::configured(
            allow_using_iteration_var,
        )));
        Linter::with_registry(registry)
    }

    #[test]
    fn test_valid_no_v_if_with_v_for() {
        let linter = create_linter();
        let result = linter.lint_template(
            r#"<div v-for="item in items" :key="item.id">{{ item }}</div>"#,
            "test.vue",
        );
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_valid_v_if_on_nested_element() {
        let linter = create_linter();
        let result = linter.lint_template(
            r#"<template v-for="item in items" :key="item.id"><div v-if="item.active">{{ item }}</div></template>"#,
            "test.vue",
        );
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_invalid_v_if_with_v_for_same_element() {
        let linter = create_linter();
        let result = linter.lint_template(
            r#"<div v-for="item in items" v-if="item.active" :key="item.id">{{ item }}</div>"#,
            "test.vue",
        );
        assert_eq!(result.warning_count, 1);
        insta::assert_debug_snapshot!(result.diagnostics);
    }

    #[test]
    fn test_invalid_v_if_not_using_v_for_var() {
        let linter = create_linter();
        let result = linter.lint_template(
            r#"<div v-for="item in items" v-if="showAll" :key="item.id">{{ item }}</div>"#,
            "test.vue",
        );
        assert_eq!(result.warning_count, 1);
        insta::assert_debug_snapshot!(result.diagnostics);
    }

    #[test]
    fn test_v_else_if_with_v_for_is_owned_by_its_dedicated_rule() {
        let linter = create_linter();
        let result = linter.lint_template(
            r#"<div v-for="item in items" v-else-if="condition" :key="item.id">{{ item }}</div>"#,
            "test.vue",
        );
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_v_if_with_v_for_substring_identifier_is_not_a_reference() {
        // Regression for #968: `itemCount` must NOT be treated as a
        // reference to `item` — the previous substring match flagged this
        // as an access-pattern false positive.
        let linter = create_linter();
        let result = linter.lint_template(
            r#"<div v-for="item in items" v-if="itemCount > 0">{{ item }}</div>"#,
            "test.vue",
        );
        assert_eq!(result.warning_count, 1);
        assert!(
            result.diagnostics[0].message.as_str().contains("access")
                || result.diagnostics[0]
                    .message
                    .as_str()
                    .contains("v-if condition"),
            "expected access-style message (not access-pattern), got: {}",
            result.diagnostics[0].message
        );
    }

    #[test]
    fn test_v_if_with_v_for_real_identifier_reference_is_flagged() {
        let linter = create_linter();
        let result = linter.lint_template(
            r#"<div v-for="item in items" v-if="item.active">{{ item }}</div>"#,
            "test.vue",
        );
        assert_eq!(result.warning_count, 1);
    }

    #[test]
    fn configured_policy_requires_a_free_loop_alias_reference() {
        let linter = create_configured_linter(true);
        let cases = [
            ("item in items", "item.active", None),
            (
                "item in items",
                "others.some(other => other.id === item.id)",
                None,
            ),
            (
                "({ enabled }, index) in items",
                "enabled && index > 0",
                None,
            ),
            ("item in items", "state[item]", None),
            ("item in items", "state.item", Some("state.item")),
            (
                "item in items",
                "'item' === selectedName",
                Some("'item' === selectedName"),
            ),
            (
                "item in items",
                "ready /* item */",
                Some("ready /* item */"),
            ),
            (
                "item in items",
                "others.some(item => item.active)",
                Some("others.some(item => item.active)"),
            ),
            (
                "item in items",
                "({ item: enabled }).item",
                Some("({ item: enabled }).item"),
            ),
            ("i in items", "ié", Some("ié")),
        ];
        for (iteration, condition, warned) in cases {
            let source = vize_carton::cstr!(r#"<div v-for="{iteration}" v-if="{condition}"/>"#);
            let result = linter.lint_template(&source, "test.vue");
            let expected: Vec<_> = warned
                .map(|value| vize_carton::cstr!(r#"v-if="{value}""#))
                .into_iter()
                .collect();
            assert_eq!(
                result
                    .diagnostics
                    .iter()
                    .map(|diagnostic| {
                        (
                            diagnostic.rule_name,
                            source
                                .get(diagnostic.start as usize..diagnostic.end as usize)
                                .unwrap(),
                        )
                    })
                    .collect::<Vec<_>>(),
                expected
                    .iter()
                    .map(|directive| ("vue/no-use-v-if-with-v-for", directive.as_str()))
                    .collect::<Vec<_>>(),
                "{source}"
            );
        }
    }

    #[test]
    fn configured_policy_allows_iteration_variable_references_only() {
        let linter = create_configured_linter(true);
        let allowed = linter.lint_template(
            r#"<div v-for="item in items" v-if="item.active">{{ item }}</div>"#,
            "test.vue",
        );
        assert_eq!(allowed.warning_count, 0, "{:#?}", allowed.diagnostics);

        let rejected = linter.lint_template(
            r#"<div v-for="item in items" v-if="showAll">{{ item }}</div>"#,
            "test.vue",
        );
        assert_eq!(rejected.warning_count, 1, "{:#?}", rejected.diagnostics);
        assert_eq!(
            rejected.diagnostics[0].message,
            "Avoid using v-if with v-for on the same element. The v-if condition does not have access to v-for scope variables"
        );
    }
}
