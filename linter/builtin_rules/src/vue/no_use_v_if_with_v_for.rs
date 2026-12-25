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

use vize_ast::{DirectiveNode, ElementNode, ExpressionNode, PropNode};
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::{LintDiagnostic, Severity};
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};
use vize_linter_rule::visitor_scope::parse_v_for_variables;
use vize_semantic::drawer::retained_expression_refs;

static META: RuleMeta = RuleMeta {
    name: "vue/no-use-v-if-with-v-for",
    description: "Disallow using `v-if` on the same element as `v-for`",
    category: RuleCategory::Essential,
    fixable: false,
    default_severity: Severity::Warning,
};

/// Disallow using v-if with v-for on the same element
pub struct NoUseVIfWithVFor;

pub struct ConfiguredNoUseVIfWithVFor {
    allow_using_iteration_var: bool,
}

impl NoUseVIfWithVFor {
    pub fn configured(allow_using_iteration_var: bool) -> ConfiguredNoUseVIfWithVFor {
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
    if element.props.len() < 2 {
        return;
    }
    // Most elements have no loop. Defer looking for the condition until the
    // loop exists; reverse lookup retains the last-directive behavior.
    let Some(v_for) = element.props.iter().rev().find_map(|prop| match prop {
        PropNode::Directive(directive) if directive.name == "for" => Some(&**directive),
        _ => None,
    }) else {
        return;
    };
    let Some(v_if) = element.props.iter().rev().find_map(|prop| match prop {
        PropNode::Directive(directive) if directive.name == "if" => Some(&**directive),
        _ => None,
    }) else {
        return;
    };
    check_pair(ctx, v_if, v_for, allow_using_iteration_var);
}

// Most elements do not have both directives. Keep reference collection and
// diagnostic construction out of the hot element hook.
#[cold]
#[inline(never)]
fn check_pair<'a>(
    ctx: &mut LintContext<'a>,
    v_if: &DirectiveNode<'a>,
    v_for: &DirectiveNode<'a>,
    allow_using_iteration_var: bool,
) {
    let aliases = v_for
        .exp
        .as_ref()
        .map(parse_v_for_variables)
        .unwrap_or_default();
    // Only a free value reference can refer to an iteration alias: a
    // shadowing callback parameter, property key or literal is not one.
    // `None` means the references are unknown: the parser refused the
    // condition, or the walk refused part of it, for example `eval`.
    let reads_alias = v_if
        .exp
        .as_ref()
        .and_then(|expression| match expression {
            ExpressionNode::Simple(simple) => {
                let retained = simple.js_ast?.as_expression()?;
                if retained.raw != simple.content {
                    return None;
                }
                retained_expression_refs(&retained)
            }
            ExpressionNode::Compound(_) => None,
        })
        .map(|references| {
            references
                .iter()
                .any(|reference| aliases.contains(&reference.name))
        });

    // Refuse an incomplete expression rather than granting the exception.
    if allow_using_iteration_var && reads_alias == Some(true) {
        return;
    }

    // Suggest filtering the list only when the condition provably reads no
    // alias. The access message holds for an unknown condition as well, since
    // `v-if` runs before `v-for` whatever it reads.
    let message = if reads_alias == Some(false) {
        ctx.t("vue/no-use-v-if-with-v-for.message_perf")
    } else {
        ctx.t("vue/no-use-v-if-with-v-for.message_access")
    };
    let help = ctx.t("vue/no-use-v-if-with-v-for.help");

    ctx.report(
        LintDiagnostic::warn(
            META.name,
            message.as_ref(),
            v_if.loc.span.start,
            v_if.loc.span.end,
        )
        .with_help(help.as_ref())
        .with_label("v-for is here", v_for.loc.span.start, v_for.loc.span.end),
    );
}

impl Rule for NoUseVIfWithVFor {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn template_hooks(&self) -> vize_linter_rule::rule::RuleHooks {
        vize_linter_rule::rule::RuleHooks::ELEMENT
    }

    fn enter_element<'a>(&self, ctx: &mut LintContext<'a>, element: &ElementNode<'a>) {
        check_element(ctx, element, false);
    }
}

impl Rule for ConfiguredNoUseVIfWithVFor {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn template_hooks(&self) -> vize_linter_rule::rule::RuleHooks {
        vize_linter_rule::rule::RuleHooks::ELEMENT
    }

    fn enter_element<'a>(&self, ctx: &mut LintContext<'a>, element: &ElementNode<'a>) {
        check_element(ctx, element, self.allow_using_iteration_var);
    }
}

#[cfg(test)]
mod tests {
    use super::NoUseVIfWithVFor;
    use vize_linter::Linter;
    use vize_linter::RuleRegistry;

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
    fn each_case_reports_its_own_message() {
        let source = include_str!(
            "../../../../tests/_fixtures/differential/linter/v-if-v-for-messages-12020/Case.vue.txt"
        );
        let result = create_linter().lint_sfc(source, "Case.vue");
        let messages: Vec<&str> = result
            .diagnostics
            .iter()
            .map(|diagnostic| diagnostic.message.as_ref())
            .collect();
        assert_eq!(
            messages,
            [
                "Avoid using v-if with v-for on the same element. The v-if condition does not have access to v-for scope variables",
                "Avoid using v-if with v-for on the same element. Use a computed property to filter the list first",
            ]
        );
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
        // reference to `item`, so the message is about filtering rather
        // than about the alias being unavailable.
        let linter = create_linter();
        let result = linter.lint_template(
            r#"<div v-for="item in items" v-if="itemCount > 0">{{ item }}</div>"#,
            "test.vue",
        );
        assert_eq!(result.warning_count, 1);
        assert_eq!(
            result.diagnostics[0].message,
            "Avoid using v-if with v-for on the same element. Use a computed property to filter the list first"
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
        assert_eq!(
            result.diagnostics[0].message,
            "Avoid using v-if with v-for on the same element. The v-if condition does not have access to v-for scope variables"
        );
    }

    #[test]
    fn an_unknown_condition_reports_the_missing_access() {
        // Deeper than the expression guard admits, so there is no tree.
        let (open, close) = ("(".repeat(400), ")".repeat(400));
        for condition in [
            "eval(code) && item.active".to_owned(),
            "eval(code) && ready".to_owned(),
            "(() => { try { return item.active } catch { return false } })()".to_owned(),
            format!("{open}item.active{close}"),
            format!("{open}ready{close}"),
        ] {
            let source = vize_shared_lib::cstr!(
                r#"<template><div v-for="item in items" v-if="{condition}">{{{{ item }}}}</div></template>"#
            );
            // The exemption needs a confirmed reference, so it never applies.
            for linter in [create_linter(), create_configured_linter(true)] {
                let result = linter.lint_sfc(&source, "test.vue");
                assert_eq!(
                    result
                        .diagnostics
                        .iter()
                        .map(|diagnostic| diagnostic.message.as_ref())
                        .collect::<Vec<&str>>(),
                    [
                        "Avoid using v-if with v-for on the same element. The v-if condition does not have access to v-for scope variables"
                    ],
                    "{condition}"
                );
            }
        }
    }

    #[test]
    fn configured_policy_requires_a_free_loop_alias_reference() {
        const SOURCE: &str = include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/differential/linter/v-if-iteration-references-12020/ConfiguredLoop.vue.txt",
        ));
        let result = create_configured_linter(true).lint_sfc(SOURCE, "ConfiguredLoop.vue");
        let expected = [
            r#"v-if="state.item""#,
            r#"v-if="'item' === selectedName""#,
            r#"v-if="ready /* item */""#,
            r#"v-if="others.some(item => item.active)""#,
            r#"v-if="({ item: enabled }).item""#,
            r#"v-if="ié""#,
            r#"v-if="check(...[state.item])""#,
            r#"v-if="others.some(item => check(...[item]))""#,
            r#"v-if="(state as typeof item).enabled""#,
            r#"v-if="eval(code) && item.active""#,
        ];
        assert_eq!(
            result
                .diagnostics
                .iter()
                .map(|diagnostic| {
                    (
                        diagnostic.rule_name,
                        &SOURCE[diagnostic.start as usize..diagnostic.end as usize],
                    )
                })
                .collect::<Vec<_>>(),
            expected.map(|directive| ("vue/no-use-v-if-with-v-for", directive)),
        );
        assert_eq!(
            create_linter()
                .lint_sfc(SOURCE, "ConfiguredLoop.vue")
                .warning_count,
            18
        );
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
            "Avoid using v-if with v-for on the same element. Use a computed property to filter the list first"
        );
    }
}
