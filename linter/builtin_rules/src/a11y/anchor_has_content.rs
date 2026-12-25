//! a11y/anchor-has-content
//!
//! Require anchor elements to have accessible content.
//!
//! Anchor elements without content are not accessible to screen reader users.
//! Content can be text, images with alt text, or elements with aria-label.
//!
//! Based on eslint-plugin-vuejs-accessibility anchor-has-content rule.

use crate::a11y::content_options::ContentOptions;
use vize_ast::{ElementNode, ExpressionNode, PropNode, TemplateChildNode};
use vize_linter_rule::a11y_helpers::{
    get_static_or_bound_literal_attribute_value, is_slot_element, string_literal_value,
};
use vize_linter_rule::a11y_markup;
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::Severity;
use vize_linter_rule::markup::{
    MarkupBindingKind, MarkupContext, MarkupElement, MarkupElementKind, MarkupNode, MarkupRule,
    MarkupTraversal,
};
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};

mod access;

use access::{
    expression_has_content, interpolation_source_has_content, markup_hides_content,
    relief_hides_content,
};

static META: RuleMeta = RuleMeta {
    name: "a11y/anchor-has-content",
    description: "Require anchor elements to have accessible content",
    category: RuleCategory::Accessibility,
    fixable: false,
    default_severity: Severity::Warning,
};

/// Require anchor elements to have accessible content
pub struct AnchorHasContent {
    options: ContentOptions,
}

#[expect(
    non_upper_case_globals,
    reason = "the unit-like rule value intentionally shares the rule type name"
)]
/// Default `a11y/anchor-has-content` rule with no project-local components.
pub const AnchorHasContent: AnchorHasContent = AnchorHasContent {
    options: ContentOptions::EMPTY,
};

impl Default for AnchorHasContent {
    fn default() -> Self {
        AnchorHasContent
    }
}

impl AnchorHasContent {
    pub fn with_accessible_children(children: Vec<vize_shared_lib::String>) -> Self {
        Self {
            options: ContentOptions::with_accessible_children(&children),
        }
    }

    pub fn from_options(options: &vize_shared_lib::config::AnchorHasContentOptions) -> Self {
        Self {
            options: ContentOptions::from_config(options),
        }
    }

    fn is_anchor(&self, element: &ElementNode<'_>) -> bool {
        is_anchor_element(element) || self.options.is_checked_component(element.tag)
    }

    fn has_directive_content(&self, element: &ElementNode<'_>) -> bool {
        has_content_directive(element) || self.options.has_directive(element)
    }

    fn has_accessible_content(&self, element: &ElementNode) -> bool {
        // Check for aria-label or aria-labelledby
        for prop in &element.props {
            if let PropNode::Attribute(attr) = prop
                && (attr.name == "aria-label" || attr.name == "aria-labelledby")
                && attr
                    .value
                    .as_ref()
                    .is_some_and(|value| !value.content.is_empty())
            {
                return true;
            }
            if let PropNode::Directive(dir) = prop
                && dir.name == "bind"
                && let Some(vize_ast::ExpressionNode::Simple(s)) = &dir.arg
                && (s.content == "aria-label" || s.content == "aria-labelledby")
                && dir.exp.as_ref().is_some_and(|expression| match expression {
                    ExpressionNode::Simple(simple) => expression_has_content(simple.content),
                    ExpressionNode::Compound(compound) => !compound.children.is_empty(),
                })
            {
                return true;
            }
        }

        if self.has_directive_content(element) {
            return true;
        }

        // Check for content in children
        for child in &element.children {
            match child {
                TemplateChildNode::Text(text) if !text.content.trim().is_empty() => {
                    return true;
                }
                TemplateChildNode::Interpolation(node) => match &node.content {
                    ExpressionNode::Simple(simple) if expression_has_content(simple.content) => {
                        return true;
                    }
                    ExpressionNode::Compound(compound) if !compound.children.is_empty() => {
                        return true;
                    }
                    _ => {}
                },
                TemplateChildNode::Element(el) => {
                    // A slot outlet is not a DOM node, so aria-hidden on it does
                    // not hide the content the parent passes in.
                    if is_slot_element(el) {
                        return true;
                    }
                    if relief_hides_content(el) {
                        continue;
                    }
                    if self.has_directive_content(el) || self.options.is_accessible_child(el.tag) {
                        return true;
                    }
                    // Check for img with alt
                    if el.tag == "img" {
                        for prop in &el.props {
                            match prop {
                                PropNode::Attribute(attr)
                                    if attr.name == "alt"
                                        && attr
                                            .value
                                            .as_ref()
                                            .is_some_and(|value| !value.content.is_empty()) =>
                                {
                                    return true;
                                }
                                PropNode::Directive(dir) if dir.name == "bind" => {
                                    if let Some(ExpressionNode::Simple(arg)) = &dir.arg
                                        && arg.is_static
                                        && arg.content == "alt"
                                        && let Some(ExpressionNode::Simple(exp)) = &dir.exp
                                        && string_literal_value(exp.content)
                                            .is_none_or(|value| !value.is_empty())
                                    {
                                        return true;
                                    }
                                }
                                _ => {}
                            }
                        }
                    }
                    // Recursively check other elements
                    if self.has_accessible_content(el) {
                        return true;
                    }
                }
                _ => {}
            }
        }

        false
    }
}

impl AnchorHasContent {
    fn has_markup_content(&self, element: &MarkupElement<'_>, source: &str) -> bool {
        let mut labelled = false;
        element.walk_bindings(&mut |binding| {
            labelled |= match binding.kind() {
                MarkupBindingKind::Attribute => {
                    (binding.is_unqualified_arg_exact("aria-label")
                        || binding.is_unqualified_arg_exact("aria-labelledby"))
                        && binding
                            .static_value()
                            .is_some_and(|value| !value.is_empty())
                }
                MarkupBindingKind::Bind => {
                    (binding.is_unqualified_arg_exact("aria-label")
                        || binding.is_unqualified_arg_exact("aria-labelledby"))
                        && binding.expression().is_some_and(expression_has_content)
                }
                _ => false,
            };
        });
        if labelled || self.has_markup_directive_content(element) {
            return true;
        }
        let mut found = false;
        element.walk_children(&mut |child| {
            if found {
                return;
            }
            found = match child {
                MarkupNode::Text(text) => text.is_significant(),
                MarkupNode::Interpolation(range) => {
                    interpolation_source_has_content(source, range.start, range.end)
                }
                MarkupNode::Element(child) => {
                    child.kind() == MarkupElementKind::Slot
                        || child.is_unqualified_tag_exact("slot")
                        || (!markup_hides_content(&child)
                            && (self.has_markup_directive_content(&child)
                                || self.options.is_accessible_child(child.tag())
                                || (child.is_unqualified_tag_exact("img")
                                    && Self::has_markup_alt(&child))
                                || self.has_markup_content(&child, source)))
                }
                _ => false,
            };
        });
        found
    }

    fn has_markup_alt(image: &MarkupElement<'_>) -> bool {
        let mut found = false;
        image.walk_bindings(&mut |binding| {
            found |= match binding.kind() {
                MarkupBindingKind::Attribute => {
                    binding.is_unqualified_arg_exact("alt")
                        && binding
                            .static_value()
                            .is_some_and(|value| !value.is_empty())
                }
                // A blank or non-literal bound alt counts, as on the template path.
                MarkupBindingKind::Bind => {
                    binding.is_static_unqualified_arg_exact("alt")
                        && binding
                            .literal_string_value()
                            .is_none_or(|value| !value.is_empty())
                }
                _ => false,
            };
        });
        found
    }

    fn has_markup_directive_content(&self, element: &MarkupElement<'_>) -> bool {
        has_markup_content_directive(element) || self.options.has_markup_directive(element)
    }

    fn is_markup_anchor(&self, element: &MarkupElement<'_>) -> bool {
        is_markup_anchor(element) || self.options.is_checked_component(element.tag())
    }
}

fn has_content_directive(element: &ElementNode<'_>) -> bool {
    element.props.iter().any(|prop| {
        matches!(prop, PropNode::Directive(directive) if matches!(directive.name, "text" | "html")
        && directive.exp.as_ref().is_some_and(|expression| match expression {
            ExpressionNode::Simple(simple) => expression_has_content(simple.content),
            ExpressionNode::Compound(compound) => !compound.children.is_empty(),
        }))
    })
}

fn has_markup_content_directive(element: &MarkupElement<'_>) -> bool {
    let mut found = false;
    element.walk_bindings(&mut |binding| {
        found |= binding.kind() == MarkupBindingKind::Custom
            && (binding.is_unqualified_arg_exact("text")
                || binding.is_unqualified_arg_exact("html"))
            && binding.expression().is_some_and(expression_has_content);
    });
    found
}

fn is_anchor_element(element: &ElementNode<'_>) -> bool {
    element.tag == "a"
        || (element.tag == "component"
            && get_static_or_bound_literal_attribute_value(element, "is") == Some("a"))
}

fn is_markup_anchor(element: &MarkupElement<'_>) -> bool {
    element.is_unqualified_tag_exact("a")
        || (element.is_unqualified_tag_exact("component")
            && a11y_markup::get_static_or_bound_literal_markup_value(element, "is") == Some("a"))
}

impl MarkupRule for AnchorHasContent {
    fn name(&self) -> &'static str {
        META.name
    }

    fn traversal(&self) -> MarkupTraversal {
        MarkupTraversal::Elements
    }

    fn enter_element<'a>(&self, ctx: &mut MarkupContext<'_, 'a>, element: &MarkupElement<'a>) {
        if !self.is_markup_anchor(element)
            || markup_hides_content(element)
            || self.has_markup_content(element, ctx.lint().source)
        {
            return;
        }
        let message = ctx.lint().t("a11y/anchor-has-content.message");
        let help = ctx.lint().t("a11y/anchor-has-content.help");
        ctx.lint().warn_at_with_help(message, element.range(), help);
    }
}

impl Rule for AnchorHasContent {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn as_markup_rule(&self) -> Option<&dyn MarkupRule> {
        Some(self)
    }

    fn enter_element<'a>(&self, ctx: &mut LintContext<'a>, element: &ElementNode<'a>) {
        if !self.is_anchor(element) || relief_hides_content(element) {
            return;
        }

        if !self.has_accessible_content(element) {
            ctx.warn_with_help(
                ctx.t("a11y/anchor-has-content.message"),
                &element.loc,
                ctx.t("a11y/anchor-has-content.help"),
            );
        }
    }
}

#[cfg(test)]
mod tests {
    use super::AnchorHasContent;
    use vize_linter::Linter;
    use vize_linter::RuleRegistry;

    fn create_linter() -> Linter {
        let mut registry = RuleRegistry::new();
        registry.register(Box::new(AnchorHasContent));
        Linter::with_registry(registry)
    }

    #[test]
    fn configured_accessible_child_accepts_pascal_and_kebab_component_spellings() {
        let mut registry = RuleRegistry::new();
        registry.register(Box::new(AnchorHasContent::with_accessible_children(vec![
            "RetryImage".into(),
        ])));
        let linter = Linter::with_registry(registry);
        for source in [
            r#"<a href="/"><RetryImage /></a>"#,
            r#"<a href="/"><retry-image /></a>"#,
        ] {
            let result = linter.lint_template(source, "test.vue");
            assert_eq!(
                result.warning_count, 0,
                "{source}: {:?}",
                result.diagnostics
            );
        }
        let result = linter.lint_template(r#"<a href="/"><OtherImage /></a>"#, "test.vue");
        assert_eq!(result.warning_count, 1, "{:?}", result.diagnostics);
    }

    #[test]
    fn test_valid_with_text() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<a href="/">Home</a>"#, "test.vue");
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_valid_with_aria_label() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<a href="/" aria-label="Home"></a>"#, "test.vue");
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_invalid_empty() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<a href="/"></a>"#, "test.vue");
        assert_eq!(result.warning_count, 1);
    }

    #[test]
    fn test_invalid_whitespace_only() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<a href="/">   </a>"#, "test.vue");
        assert_eq!(result.warning_count, 1);
    }

    #[test]
    fn test_valid_with_default_slot() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<a href="/"><slot></slot></a>"#, "test.vue");
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_valid_with_bound_img_alt() {
        let linter = create_linter();
        let result = linter.lint_template(
            r#"<a :href="href"><img :src="src" :alt="alt" /></a>"#,
            "test.vue",
        );
        assert_eq!(result.warning_count, 0, "{:?}", result.diagnostics);
    }

    #[test]
    fn test_empty_img_alt_does_not_name_anchor() {
        let linter = create_linter();
        for source in [
            r#"<a href="/"><img src="x.png" alt="" /></a>"#,
            r#"<a href="/"><img src="x.png" :alt="''" /></a>"#,
            r#"<a href="/"><img src="x.png" /></a>"#,
        ] {
            let result = linter.lint_template(source, "test.vue");
            assert_eq!(
                result.warning_count, 1,
                "{source}: {:?}",
                result.diagnostics
            );
        }
    }

    #[test]
    fn aligns_hidden_names_dynamic_content_and_component_anchors() {
        let result = create_linter().lint_template(
            r#"<a href="/a"><span aria-hidden="true">Settings</span></a>
<a href="/b" aria-label=""></a>
<component is="a" href="/c"></component>
<a href="/d"><span v-text="label"></span></a>
<a href="/e" aria-hidden="true"></a>"#,
            "test.vue",
        );
        assert_eq!(result.warning_count, 3, "{:?}", result.diagnostics);
    }

    #[test]
    fn third_party_shapes_follow_vue_rendering() {
        let cases = [
            // An svg accessible name is content for the link.
            (
                r#"<a href="/a"><svg role="img" aria-label="Settings"><path d="M0 0h1" /></svg></a>"#,
                0,
            ),
            (r#"<a href="/b"><slot aria-hidden="true" /></a>"#, 0),
            (r#"<a href="/c" v-text="label"></a>"#, 0),
            (r#"<a href="/d" v-html="html"></a>"#, 0),
            (r#"<a href="/f">{{ undefined }}</a>"#, 1),
            (
                r#"<a href="/a"><span :aria-hidden="hidden">Settings</span></a>"#,
                1,
            ),
            (r#"<a href="/a"><span aria-hidden>Settings</span></a>"#, 1),
            (r#"<a href="/a" aria-hidden></a>"#, 0),
            (r#"<a href="/a" :aria-hidden="hidden"></a>"#, 0),
            (r#"<a href="/a"><img aria-hidden alt="foo" /></a>"#, 1),
            // A child component's aria-label falls through to its root.
            (
                r#"<a href="/a"><MyIcon name="star" aria-label="Settings" /></a>"#,
                0,
            ),
            // Vue omits a binding whose value is undefined.
            (r#"<a href="/a" :aria-label="undefined"></a>"#, 1),
            (r#"<a href="/a" :aria-hidden="false"></a>"#, 1),
        ];
        for (source, warnings) in cases {
            let result = create_linter().lint_template(source, "test.vue");
            assert_eq!(
                result.warning_count, warnings,
                "{source}: {:?}",
                result.diagnostics
            );
        }
    }
}
