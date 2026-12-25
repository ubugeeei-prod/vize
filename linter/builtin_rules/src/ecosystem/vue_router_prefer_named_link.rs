//! ecosystem/vue-router-prefer-named-link
//!
//! Prefer named route objects for static RouterLink targets.
//!
//! Vue Router typed routes can autocomplete both paths and names, but route
//! names preserve params and future route refactors much better than string
//! paths. This rule keeps template links aligned with typed editor assistance.

use super::router_link_require_to::is_router_link_tag;
use vize_ast::{DirectiveNode, ElementNode, ExpressionNode, PropNode};
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::Severity;
use vize_linter_rule::markup::{
    MarkupBinding, MarkupBindingKind, MarkupContext, MarkupElement, MarkupRule, MarkupTraversal,
};
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};

static META: RuleMeta = RuleMeta {
    name: "ecosystem/vue-router-prefer-named-link",
    description: "Prefer named route objects over static path strings in RouterLink",
    category: RuleCategory::Ecosystem,
    fixable: false,
    default_severity: Severity::Warning,
};

/// Implements the `ecosystem/vue-router-prefer-named-link` lint rule.
pub struct VueRouterPreferNamedLink;

impl MarkupRule for VueRouterPreferNamedLink {
    fn name(&self) -> &'static str {
        META.name
    }

    fn traversal(&self) -> MarkupTraversal {
        MarkupTraversal::Elements
    }

    fn enter_element<'a>(&self, ctx: &mut MarkupContext<'_, 'a>, element: &MarkupElement<'a>) {
        if !is_router_link_tag(element.tag()) {
            return;
        }

        element.walk_bindings(&mut |binding| {
            if is_markup_static_path_to_binding(&binding) {
                report_markup_static_path(ctx, binding.range());
            }
        });
    }
}

impl Rule for VueRouterPreferNamedLink {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn as_markup_rule(&self) -> Option<&dyn MarkupRule> {
        Some(self)
    }

    // Bound string and object literals need their authored expression text;
    // the direct OXC attribute projection intentionally does not retain it.
    fn jsx_needs_lowering(&self) -> bool {
        true
    }

    fn enter_element<'a>(&self, ctx: &mut LintContext<'a>, element: &ElementNode<'a>) {
        if !is_router_link_tag(element.tag) {
            return;
        }

        for prop in &element.props {
            if !is_static_path_to_prop(prop) {
                continue;
            }

            ctx.warn_with_help(
                "Prefer a named route object for RouterLink targets",
                prop.loc(),
                "Use `:to=\"{ name: 'route-name' }\"` so route params and Vue Router 5 typed routes stay visible to the editor.",
            );
        }
    }
}

fn is_markup_static_path_to_binding(binding: &MarkupBinding<'_>) -> bool {
    match binding.kind() {
        MarkupBindingKind::Attribute => {
            binding.arg_name() == Some("to") && binding.static_value().is_some_and(is_internal_path)
        }
        MarkupBindingKind::Bind if binding.arg_name() == Some("to") => {
            let Some(expression) = binding.expression() else {
                return false;
            };
            let expression = expression.trim();
            static_string_literal_value(expression).is_some_and(is_internal_path)
                || object_path_literal_value(expression).is_some_and(is_internal_path)
        }
        _ => false,
    }
}

fn report_markup_static_path(
    ctx: &mut MarkupContext<'_, '_>,
    range: vize_linter_rule::ir::ByteRange,
) {
    ctx.lint().warn_at_with_help(
        "Prefer a named route object for RouterLink targets",
        range,
        "Use `:to=\"{ name: 'route-name' }\"` so route params and Vue Router 5 typed routes stay visible to the editor.",
    );
}

fn is_static_path_to_prop(prop: &PropNode<'_>) -> bool {
    match prop {
        PropNode::Attribute(attr) => {
            attr.name == "to"
                && attr
                    .value
                    .as_ref()
                    .is_some_and(|value| is_internal_path(value.content))
        }
        PropNode::Directive(directive) => is_static_path_to_bind(directive),
    }
}

fn is_static_path_to_bind(directive: &DirectiveNode<'_>) -> bool {
    if directive.name != "bind" {
        return false;
    }
    if !matches!(
        directive.arg.as_ref(),
        Some(ExpressionNode::Simple(arg)) if arg.content == "to"
    ) {
        return false;
    }

    let Some(ExpressionNode::Simple(exp)) = directive.exp.as_ref() else {
        return false;
    };
    let exp = exp.content.trim();
    static_string_literal_value(exp).is_some_and(is_internal_path)
        || object_path_literal_value(exp).is_some_and(is_internal_path)
}

fn is_internal_path(value: &str) -> bool {
    value.starts_with('/') && !value.starts_with("//")
}

fn static_string_literal_value(value: &str) -> Option<&str> {
    let bytes = value.as_bytes();
    let quote = *bytes.first()?;
    if bytes.len() < 2 || (quote != b'\'' && quote != b'"') || bytes.last() != Some(&quote) {
        return None;
    }
    let inner = value.get(1..value.len() - 1)?;
    (!inner.contains('\\')).then_some(inner)
}

fn object_path_literal_value(value: &str) -> Option<&str> {
    let path_pos = value.find("path")?;
    let after_path = value.get(path_pos + "path".len()..)?;
    let after_colon = after_path.trim_start().strip_prefix(':')?.trim_start();
    static_string_literal_value(after_colon.split([',', '}']).next()?.trim())
}

#[cfg(test)]
#[expect(
    clippy::disallowed_macros,
    reason = "snapshot fixture uses insta's format!"
)]
mod tests {
    use super::VueRouterPreferNamedLink;
    use vize_linter::Linter;
    use vize_linter::RuleRegistry;

    fn create_linter() -> Linter {
        let mut registry = RuleRegistry::new();
        registry.register(Box::new(VueRouterPreferNamedLink));
        Linter::with_registry(registry)
    }

    #[test]
    fn accepts_named_route_object() {
        let result =
            create_linter().lint_template(r#"<RouterLink :to="{ name: 'home' }" />"#, "test.vue");
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn reports_static_path() {
        let result = create_linter().lint_template(r#"<RouterLink to="/users" />"#, "test.vue");
        assert_eq!(result.warning_count, 1);
        insta::assert_debug_snapshot!(result.diagnostics);
    }

    #[test]
    fn reports_bound_static_string_and_object_path() {
        let result = create_linter().lint_template(
            r#"<div><RouterLink :to="'/users'" /><RouterLink :to="{ path: '/settings' }" /></div>"#,
            "test.vue",
        );
        assert_eq!(result.warning_count, 2);
    }

    #[test]
    fn ignores_external_like_protocol_relative_path() {
        let result =
            create_linter().lint_template(r#"<RouterLink to="//cdn.test/app" />"#, "test.vue");
        assert_eq!(result.warning_count, 0);
    }
}
