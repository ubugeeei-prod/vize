mod report;
use report::property_has_markerless_list;

use lightningcss::declaration::DeclarationBlock;
use lightningcss::properties::list::ListStyleType;
use lightningcss::properties::{Property, PropertyId};
use lightningcss::rules::CssRule as LCssRule;
use lightningcss::selector::{Component, Selector};
use vize_ast::{ElementNode, ElementType, PropNode};
use vize_linter_rule::context::LintContext;
use vize_linter_rule::css_engine::parse_stylesheet;
use vize_linter_rule::diagnostic::{Fix, LintDiagnostic, TextEdit};
use vize_linter_rule::markup::{MarkupBindingKind, MarkupContext, MarkupElement, MarkupRule};
use vize_linter_rule::rule::{Rule, RuleMeta};
use vize_shared_lib::FxHashSet;

use vize_linter_rule::a11y_helpers::string_literal_value;
use vize_linter_rule::a11y_helpers::{
    AuthoredAttr, get_implicit_role, get_implicit_role_by_attr,
    get_static_or_bound_literal_attribute_value,
};

/// Disallow redundant ARIA roles
#[derive(Default)]
pub struct NoRedundantRoles;

impl NoRedundantRoles {
    fn first_static_attribute_value<'a>(
        element: &MarkupElement<'a>,
        name: &str,
        literal_bind: bool,
    ) -> Option<&'a str> {
        let mut found = false;
        let mut value = None;
        element.walk_bindings_named(name, &mut |binding| {
            if found {
                return;
            }
            match binding.kind() {
                MarkupBindingKind::Attribute if binding.is_static_unqualified_arg_exact(name) => {
                    found = true;
                    value = binding.static_value();
                }
                // Vue renders a string-literal bind as the static attribute value.
                // JSX `role={"button"}` stays outside that boundary.
                MarkupBindingKind::Bind
                    if literal_bind && binding.is_static_unqualified_arg_exact(name) =>
                {
                    let Some(expression) = binding.expression() else {
                        return;
                    };
                    let Some(literal) = string_literal_value(expression) else {
                        return;
                    };
                    found = true;
                    value = Some(literal);
                }
                _ => {}
            }
        });
        value
    }

    fn markup_implicit_role<'a>(element: &MarkupElement<'a>) -> Option<&'static str> {
        let tag = element.tag();
        if !element.is_unqualified_tag_exact(tag) {
            return None;
        }

        get_implicit_role_by_attr(tag, |name| markup_authored_attr(element, name))
    }

    /// Whether `role` is the page landmark of a `<header>` or `<footer>`.
    ///
    /// HTML-AAM gives them that role only outside of sectioning content and
    /// `<main>`. Inside, the explicit role is what makes the landmark.
    fn is_page_landmark(tag: &str, role: &str) -> bool {
        matches!(
            (tag, role),
            ("header", "banner") | ("footer", "contentinfo")
        )
    }

    fn scopes_page_landmarks(tag: &str) -> bool {
        matches!(tag, "article" | "aside" | "main" | "nav" | "section")
    }

    /// Range of the first static `role` attribute, matching the value probe.
    fn redundant_role_attribute_range(
        element: &MarkupElement<'_>,
        literal_bind: bool,
    ) -> Option<vize_linter_rule::ir::ByteRange> {
        let mut seen = false;
        let mut range = None;
        element.walk_bindings_named("role", &mut |binding| {
            if seen {
                return;
            }
            match binding.kind() {
                MarkupBindingKind::Attribute if binding.is_static_unqualified_arg_exact("role") => {
                    seen = true;
                    if binding.static_value().is_some() {
                        range = Some(binding.range());
                    }
                }
                MarkupBindingKind::Bind
                    if literal_bind && binding.is_static_unqualified_arg_exact("role") =>
                {
                    let Some(expression) = binding.expression() else {
                        return;
                    };
                    if string_literal_value(expression).is_some() {
                        seen = true;
                        range = Some(binding.range());
                    }
                }
                _ => {}
            }
        });
        range
    }

    fn keeps_markerless_list_role(
        ctx: &LintContext<'_>,
        tag: &str,
        class: Option<&str>,
        role: &str,
    ) -> bool {
        if role != "list" || !matches!(tag, "ol" | "ul") {
            return false;
        }

        let Some(class) = class else {
            return false;
        };
        let classes = class
            .split_ascii_whitespace()
            .filter(|class| !class.is_empty())
            .collect::<FxHashSet<_>>();
        let Some(descriptor) = ctx.sfc_descriptor() else {
            return false;
        };

        descriptor.styles.iter().any(|style| {
            style.src.is_none()
                && vize_ir_l1::container::lang::is_css_style(style.lang.as_deref())
                && style_has_markerless_list_class(style.content.as_ref(), &classes)
        })
    }
}

fn markup_authored_attr<'a>(element: &MarkupElement<'a>, name: &str) -> AuthoredAttr<'a> {
    let mut found = AuthoredAttr::Missing;
    let mut seen = false;
    element.walk_bindings_named(name, &mut |binding| {
        // Vue applies a later `v-bind="object"` over the attribute.
        if seen
            && name == "scope"
            && binding.kind() == MarkupBindingKind::Bind
            && binding.arg_name().is_none()
        {
            found = AuthoredAttr::Dynamic;
        }
        if found != AuthoredAttr::Missing {
            return;
        }
        seen |= binding.is_static_unqualified_arg_exact(name);
        match binding.kind() {
            MarkupBindingKind::Attribute if binding.is_unqualified_arg_exact(name) => {
                found = AuthoredAttr::Static(binding.static_value().unwrap_or(""));
            }
            MarkupBindingKind::Bind if binding.is_static_unqualified_arg_exact(name) => {
                found = match binding.expression() {
                    Some(expression) => {
                        let expression = expression.trim();
                        if expression.is_empty() || matches!(expression, "null" | "undefined") {
                            AuthoredAttr::Missing
                        } else {
                            match string_literal_value(expression) {
                                Some(literal) => AuthoredAttr::Static(literal),
                                None => AuthoredAttr::Dynamic,
                            }
                        }
                    }
                    None => AuthoredAttr::Dynamic,
                };
            }
            _ => {}
        }
    });
    found
}

fn style_has_markerless_list_class(source: &str, classes: &FxHashSet<&str>) -> bool {
    let Ok(sheet) = parse_stylesheet(source) else {
        return false;
    };
    sheet
        .rules
        .0
        .iter()
        .any(|rule| css_rule_has_markerless_list_class(rule, classes))
}

fn css_rule_has_markerless_list_class(rule: &LCssRule, classes: &FxHashSet<&str>) -> bool {
    match rule {
        LCssRule::Style(rule) => {
            rule.selectors
                .0
                .iter()
                .any(|selector| selector_matches_class(selector, classes))
                && declarations_have_markerless_list(&rule.declarations)
        }
        LCssRule::Media(rule) => rule
            .rules
            .0
            .iter()
            .any(|rule| css_rule_has_markerless_list_class(rule, classes)),
        LCssRule::Supports(rule) => rule
            .rules
            .0
            .iter()
            .any(|rule| css_rule_has_markerless_list_class(rule, classes)),
        LCssRule::LayerBlock(rule) => rule
            .rules
            .0
            .iter()
            .any(|rule| css_rule_has_markerless_list_class(rule, classes)),
        _ => false,
    }
}

fn selector_matches_class(selector: &Selector, classes: &FxHashSet<&str>) -> bool {
    selector.iter().any(|component| {
        matches!(component, Component::Class(class) if classes.contains(class.0.as_ref()))
    })
}

fn declarations_have_markerless_list(declarations: &DeclarationBlock) -> bool {
    declarations
        .declarations
        .iter()
        .chain(declarations.important_declarations.iter())
        .any(property_has_markerless_list)
}

#[cfg(test)]
mod tests;
