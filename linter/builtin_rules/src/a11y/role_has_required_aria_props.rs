//! a11y/role-has-required-aria-props
//!
//! Require elements with ARIA roles to have all required ARIA properties.
//!
//! Some ARIA roles require specific ARIA attributes to be present.
//! For example, `role="checkbox"` requires `aria-checked` on a non-native element.
//! Native checkbox and radio inputs expose their checked state without it.
//!
//! ## Examples
//!
//! ### Invalid
//! ```vue
//! <div role="checkbox">Check</div>
//! <div role="slider">Slider</div>
//! ```
//!
//! ### Valid
//! ```vue
//! <div role="checkbox" aria-checked="false">Check</div>
//! <div role="slider" aria-valuenow="50" aria-valuemin="0" aria-valuemax="100">Slider</div>
//! ```

use vize_ast::{ElementNode, ElementType, ExpressionNode, PropNode};
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::Severity;
use vize_linter_rule::ir::ByteRange;
use vize_linter_rule::markup::{
    MarkupBindingKind, MarkupContext, MarkupElement, MarkupElementKind, MarkupRule, MarkupTraversal,
};
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};

use vize_linter_rule::a11y_helpers::{
    get_required_aria_props, get_static_or_bound_literal_attribute_value,
};
use vize_linter_rule::a11y_markup::{
    get_static_markup_attribute_value, get_static_or_bound_literal_markup_value,
    get_static_or_bound_literal_markup_value_ignore_ascii_case, is_vue_is_component,
};

static META: RuleMeta = RuleMeta {
    name: "a11y/role-has-required-aria-props",
    description: "Require ARIA roles to have required properties",
    category: RuleCategory::Accessibility,
    fixable: false,
    default_severity: Severity::Warning,
};

/// Require ARIA roles to have required properties
#[derive(Default)]
pub struct RoleHasRequiredAriaProps;

fn has_aria_attribute_or_binding(element: &ElementNode, name: &str) -> bool {
    element.props.iter().any(|prop| match prop {
        PropNode::Attribute(attr) => attr.name.eq_ignore_ascii_case(name),
        PropNode::Directive(dir) => {
            dir.name == "bind"
                && matches!(
                    &dir.arg,
                    Some(ExpressionNode::Simple(s))
                        if s.is_static && s.content.eq_ignore_ascii_case(name)
                )
        }
    })
}

/// The attributes that decide which state an element exposes natively.
struct NativeElement<'a> {
    tag: &'a str,
    input_type: Option<&'a str>,
    has_multiple: bool,
    size: Option<&'a str>,
}

impl NativeElement<'_> {
    /// Whether the element itself exposes the state that `prop` would describe.
    ///
    /// `role="heading"` on an `<h2>` is redundant, but its level is not missing.
    fn has_state(&self, role: &str, prop: &str) -> bool {
        match role {
            "heading" => matches!(self.tag, "h1" | "h2" | "h3" | "h4" | "h5" | "h6"),
            "meter" => self.tag == "meter",
            "option" => self.tag == "option",
            "slider" => self.is_input("range"),
            "combobox" => self.is_drop_down(),
            _ => prop == "aria-checked" && (self.is_input("checkbox") || self.is_input("radio")),
        }
    }

    fn is_input(&self, kind: &str) -> bool {
        self.tag == "input"
            && self
                .input_type
                .is_some_and(|value| value.eq_ignore_ascii_case(kind))
    }

    /// A `<select>` with `multiple` or several rows is a listbox instead.
    fn is_drop_down(&self) -> bool {
        let has_rows = self
            .size
            .and_then(|size| size.trim().parse::<u32>().ok())
            .is_some_and(|size| size > 1);
        self.tag == "select" && !self.has_multiple && !has_rows
    }
}

fn is_focusable_separator(element: &ElementNode) -> bool {
    if has_aria_attribute_or_binding(element, "tabindex") {
        return true;
    }
    if matches!(
        element.tag,
        "button" | "input" | "select" | "textarea" | "summary"
    ) {
        return true;
    }
    if matches!(element.tag, "a" | "area") && has_aria_attribute_or_binding(element, "href") {
        return true;
    }
    if has_aria_attribute_or_binding(element, "contenteditable") {
        return vize_linter_rule::a11y_helpers::get_static_attribute_value(
            element,
            "contenteditable",
        ) != Some("false");
    }
    false
}

/// A static attribute, or a bind with a static argument.
fn has_markup_attribute_or_binding(element: &MarkupElement<'_>, name: &str) -> bool {
    let mut found = false;
    element.walk_bindings_named(name, &mut |binding| {
        found |= match binding.kind() {
            MarkupBindingKind::Attribute => binding.is_unqualified_arg_eq_ignore_ascii_case(name),
            MarkupBindingKind::Bind => binding.is_static_unqualified_arg_eq_ignore_ascii_case(name),
            _ => false,
        };
    });
    found
}

fn is_focusable_markup_separator(element: &MarkupElement<'_>) -> bool {
    if has_markup_attribute_or_binding(element, "tabindex")
        || ["button", "input", "select", "textarea", "summary"]
            .iter()
            .any(|tag| element.is_unqualified_tag_exact(tag))
        || ((element.is_unqualified_tag_exact("a") || element.is_unqualified_tag_exact("area"))
            && has_markup_attribute_or_binding(element, "href"))
    {
        return true;
    }
    has_markup_attribute_or_binding(element, "contenteditable")
        && get_static_markup_attribute_value(element, "contenteditable") != Some("false")
}

impl MarkupRule for RoleHasRequiredAriaProps {
    fn name(&self) -> &'static str {
        META.name
    }

    fn traversal(&self) -> MarkupTraversal {
        MarkupTraversal::Elements
    }

    fn enter_element<'a>(&self, ctx: &mut MarkupContext<'_, 'a>, element: &MarkupElement<'a>) {
        if matches!(
            element.kind(),
            MarkupElementKind::Component | MarkupElementKind::Slot | MarkupElementKind::Template
        ) || is_vue_is_component(element)
        {
            return;
        }
        let Some(role) =
            get_static_or_bound_literal_markup_value_ignore_ascii_case(element, "role")
        else {
            return;
        };
        let native = NativeElement {
            tag: Some(element.tag())
                .filter(|tag| element.is_unqualified_tag_exact(tag))
                .unwrap_or_default(),
            input_type: get_static_or_bound_literal_markup_value(element, "type"),
            has_multiple: has_markup_attribute_or_binding(element, "multiple"),
            size: get_static_or_bound_literal_markup_value(element, "size"),
        };
        let mut seen = Vec::new();
        for token in role.split_whitespace() {
            let token = token.to_ascii_lowercase();
            if token.is_empty() || seen.iter().any(|seen| seen == &token) {
                continue;
            }
            seen.push(token.clone());
            if token == "separator" && !is_focusable_markup_separator(element) {
                continue;
            }
            report_missing(ctx.lint(), &token, element.range(), |prop| {
                native.has_state(&token, prop) || has_markup_attribute_or_binding(element, prop)
            });
        }
    }
}

/// ARIA in HTML forbids aria-checked on native checkbox/radio inputs:
/// their checked state already supplies the required role state.
fn report_missing(
    ctx: &mut LintContext<'_>,
    role: &str,
    range: ByteRange,
    has_prop: impl Fn(&str) -> bool,
) {
    let required_props = get_required_aria_props(role);
    for &required_prop in required_props {
        if has_prop(required_prop) {
            continue;
        }
        let message = ctx.t_fmt(
            "a11y/role-has-required-aria-props.message",
            &[("role", role), ("prop", required_prop)],
        );
        let help = ctx.t_fmt(
            "a11y/role-has-required-aria-props.help",
            &[("role", role), ("props", &required_props.join(", "))],
        );
        ctx.warn_at_with_help(message, range, help);
    }
}

impl Rule for RoleHasRequiredAriaProps {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn as_markup_rule(&self) -> Option<&dyn MarkupRule> {
        Some(self)
    }

    fn enter_element<'a>(&self, ctx: &mut LintContext<'a>, element: &ElementNode<'a>) {
        if element.tag_type == ElementType::Component
            || matches!(element.tag_type, ElementType::Slot | ElementType::Template)
            || element.props.iter().any(|prop| {
                matches!(prop, PropNode::Attribute(attr)
                    if attr.name.eq_ignore_ascii_case("is")
                        && attr.value.as_ref().is_some_and(|value| value.content.starts_with("vue:")))
            })
        {
            return;
        }

        let Some(role) = get_static_or_bound_literal_attribute_value(element, "role") else {
            return;
        };
        let native = NativeElement {
            tag: element.tag,
            input_type: get_static_or_bound_literal_attribute_value(element, "type"),
            has_multiple: has_aria_attribute_or_binding(element, "multiple"),
            size: get_static_or_bound_literal_attribute_value(element, "size"),
        };
        let range =
            vize_linter_rule::ir::ByteRange::new(element.loc.span.start, element.loc.span.end);
        let mut seen = Vec::new();
        for token in role.split_whitespace() {
            let token = token.to_ascii_lowercase();
            if token.is_empty() || seen.iter().any(|seen| seen == &token) {
                continue;
            }
            seen.push(token.clone());
            if token == "separator" && !is_focusable_separator(element) {
                continue;
            }
            report_missing(ctx, &token, range, |prop| {
                native.has_state(&token, prop) || has_aria_attribute_or_binding(element, prop)
            });
        }
    }
}

#[cfg(test)]
mod tests;
