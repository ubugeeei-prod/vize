//! a11y/role-img-has-name
//!
//! WAI-ARIA 1.2 marks the `img` role as requiring an accessible name.
//! An empty `alt` removes the implicit image role, so `role="img"` puts it back
//! without a name. `a11y/no-redundant-roles` keeps that attribute on purpose.
//!
//! An SVG element also takes its name from a direct `<title>` child.

use vize_ast::ElementNode;
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::Severity;
use vize_linter_rule::markup::{
    MarkupBindingKind, MarkupContext, MarkupElement, MarkupNode, MarkupRule, MarkupTraversal,
};
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};

use vize_linter_rule::a11y_helpers::string_literal_value;
use vize_linter_rule::a11y_values::has_accessible_child;
use vize_shared_lib::is_svg_tag;

static META: RuleMeta = RuleMeta {
    name: "a11y/role-img-has-name",
    description: "Require an accessible name on elements with role=\"img\"",
    category: RuleCategory::Accessibility,
    fixable: false,
    default_severity: Severity::Warning,
};

const MESSAGE: &str = "Elements with role=\"img\" require an accessible name";
const HELP: &str = "Add aria-label, aria-labelledby, or title. An img can also use a non-empty alt, and an svg a <title> child.";

/// Report `role="img"` when the element has no accessible name.
#[derive(Default)]
pub struct RoleImgHasName;

#[derive(Clone, Copy)]
enum Attr<'a> {
    Missing,
    Dynamic,
    Static(&'a str),
}

/// The first static attribute or statically named bind called `name`.
fn attribute<'a>(element: &MarkupElement<'a>, name: &str) -> Attr<'a> {
    let mut found = None;
    element.walk_bindings(&mut |binding| {
        if found.is_some() {
            return;
        }
        match binding.kind() {
            MarkupBindingKind::Attribute if binding.is_unqualified_arg_exact(name) => {
                found = Some(Attr::Static(binding.static_value().unwrap_or("")));
            }
            MarkupBindingKind::Bind if binding.is_static_unqualified_arg_exact(name) => {
                found = Some(match binding.expression().and_then(string_literal_value) {
                    Some(value) => Attr::Static(value),
                    None => Attr::Dynamic,
                });
            }
            _ => {}
        }
    });
    found.unwrap_or(Attr::Missing)
}

fn role_is_img(value: &str) -> bool {
    value.split_whitespace().any(|token| token == "img")
}

fn supplies_name(attr: Attr<'_>) -> bool {
    match attr {
        Attr::Dynamic => true,
        Attr::Static(value) => !value.trim().is_empty(),
        Attr::Missing => false,
    }
}

/// Whether an SVG element has a direct `<title>` child that renders text.
fn has_svg_title(source: &str, element: &MarkupElement<'_>) -> bool {
    if !is_svg_tag(element.tag()) {
        return false;
    }
    let mut found = false;
    element.walk_children(&mut |child| {
        if !found
            && let MarkupNode::Element(child) = child
            && child.is_unqualified_tag_exact("title")
        {
            found = has_accessible_child(source, &child) || has_text_directive(&child);
        }
    });
    found
}

fn has_text_directive(element: &MarkupElement<'_>) -> bool {
    let mut found = false;
    element.walk_bindings(&mut |binding| {
        found |= binding.kind() == MarkupBindingKind::Custom
            && (binding.is_static_unqualified_arg_exact("text")
                || binding.is_static_unqualified_arg_exact("html"))
            && binding.has_value()
            && binding
                .expression()
                .and_then(string_literal_value)
                .is_none_or(|text| !text.trim().is_empty());
    });
    found
}

fn has_accessible_name(element: &MarkupElement<'_>) -> bool {
    supplies_name(attribute(element, "aria-label"))
        || supplies_name(attribute(element, "aria-labelledby"))
        || supplies_name(attribute(element, "title"))
        || (element.is_unqualified_tag_exact("img") && supplies_name(attribute(element, "alt")))
}

fn check(ctx: &mut LintContext<'_>, element: &MarkupElement<'_>) {
    let Attr::Static(role) = attribute(element, "role") else {
        return;
    };
    if role_is_img(role) && !has_accessible_name(element) && !has_svg_title(ctx.source, element) {
        ctx.warn_at_with_help(MESSAGE, element.range(), HELP);
    }
}

impl MarkupRule for RoleImgHasName {
    fn name(&self) -> &'static str {
        META.name
    }

    fn traversal(&self) -> MarkupTraversal {
        MarkupTraversal::Elements
    }

    fn enter_element<'a>(&self, ctx: &mut MarkupContext<'_, 'a>, element: &MarkupElement<'a>) {
        check(ctx.lint(), element);
    }
}

impl Rule for RoleImgHasName {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn as_markup_rule(&self) -> Option<&dyn MarkupRule> {
        Some(self)
    }

    fn enter_element<'a>(&self, ctx: &mut LintContext<'a>, element: &ElementNode<'a>) {
        check(ctx, &MarkupElement::new(element));
    }
}

#[cfg(test)]
mod tests {
    use vize_linter::Linter;

    const ISSUE: &str = r#"<script setup lang="ts">
const source = "/a.png";
</script>

<template>
  <div>
    <img :src="source" alt="" role="img" />
    <img :src="source" role="img" />
    <img :src="source" alt="" />
  </div>
</template>
"#;

    fn lines(source: &str) -> Vec<u32> {
        let result = Linter::new()
            .with_enabled_rules(Some(vec!["a11y/role-img-has-name".into()]))
            .lint_sfc(source, "RoleImage.vue");
        result
            .diagnostics
            .into_iter()
            .filter(|diagnostic| diagnostic.rule_name == "a11y/role-img-has-name")
            .map(|diagnostic| {
                source[..diagnostic.start as usize]
                    .bytes()
                    .filter(|byte| *byte == b'\n')
                    .count() as u32
                    + 1
            })
            .collect()
    }

    #[test]
    fn empty_alt_with_role_img_and_a_bare_role_img_are_unnamed() {
        assert_eq!(lines(ISSUE), vec![7, 8]);
    }

    #[test]
    fn a_non_empty_alt_names_the_image_role() {
        let source = "<template>\n  <img src=\"/a.png\" alt=\"Network diagram\" role=\"img\" />\n</template>\n";
        assert!(lines(source).is_empty());
    }

    #[test]
    fn aria_label_or_title_names_a_non_img_element() {
        let labelled =
            "<template>\n  <span role=\"img\" aria-label=\"Status\"></span>\n</template>\n";
        let titled = "<template>\n  <span role=\"img\" title=\"Status\"></span>\n</template>\n";
        assert!(lines(labelled).is_empty());
        assert!(lines(titled).is_empty());
    }

    #[test]
    fn a_span_with_role_img_and_no_name_is_reported() {
        let source = "<template>\n  <span role=\"img\"></span>\n</template>\n";
        assert_eq!(lines(source), vec![2]);
    }

    #[test]
    fn a_direct_svg_title_with_text_names_the_image() {
        let source = include_str!(
            "../../../../tests/_fixtures/differential/linter/role-img-svg-title/Case.vue.txt"
        );
        let expected: Vec<u32> = source
            .lines()
            .zip(1..)
            .filter(|(line, _)| line.contains("data-unnamed"))
            .map(|(_, line)| line)
            .collect();
        assert_eq!(expected.len(), 7);
        assert_eq!(lines(source), expected);
    }
}
