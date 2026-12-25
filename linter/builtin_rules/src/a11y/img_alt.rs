//! a11y/img-alt
//!
//! Require alt attribute on <img> elements for accessibility.
//!
//! Images must have an alt attribute for screen readers.
//! Decorative images should have an empty alt attribute.
//!
//! Based on eslint-plugin-vuejs-accessibility alt-text rule.

use vize_ast::ElementNode;
use vize_linter_rule::attribute_policy::{ImageAltMessages, ImageAltPolicy};
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::Severity;
use vize_linter_rule::markup::{MarkupBindingKind, MarkupContext, MarkupElement, MarkupRule};
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};

static META: RuleMeta = RuleMeta {
    name: "a11y/img-alt",
    description: "Require alt attribute on images for accessibility",
    category: RuleCategory::Accessibility,
    fixable: false,
    default_severity: Severity::Warning,
};

/// Require alt attribute on images
#[derive(Default)]
pub struct ImgAlt;

/// Markup-IR entry point for `a11y/img-alt`.
///
/// An HTML-shaped rule: it only inspects the tag name and whether *some* `alt`
/// binding exists (static `alt="…"`, dynamic `:alt`, or JSX `alt={…}`). Because
/// the [`MarkupElement`] facade answers those questions over both backends, the
/// same rule runs unchanged on a Vue `<img>` and a JSX `<img />` projected
/// directly from the OXC AST — no synthetic template AST in between.
impl MarkupRule for ImgAlt {
    fn name(&self) -> &'static str {
        META.name
    }

    fn traversal(&self) -> vize_linter_rule::markup::MarkupTraversal {
        vize_linter_rule::markup::MarkupTraversal::Elements
    }

    fn enter_element<'a>(&self, ctx: &mut MarkupContext<'_, 'a>, element: &MarkupElement<'a>) {
        let policy = ImageAltPolicy::for_tag(element.tag());
        if !policy.applies() {
            return;
        }

        // An `alt` exists if there is any binding whose argument is `alt`,
        // whether it is a plain attribute (`alt="x"`), a `v-bind`/`:alt`, or a
        // JSX `alt={…}`.
        let template = ctx.is_template();
        let mut has_alt = false;
        element.walk_bindings_named("alt", &mut |binding| {
            if matches!(
                binding.kind(),
                MarkupBindingKind::Attribute | MarkupBindingKind::Bind
            ) && binding.arg_name_eq("alt")
                && (!template || binding.is_static_unqualified_arg_eq_ignore_ascii_case("alt"))
            {
                has_alt = true;
            }
        });

        if policy.is_missing(has_alt) {
            let text = ImageAltMessages::from_lookup(|key| ctx.lint().t(key));
            ctx.lint()
                .warn_at_with_help(text.message(), element.range(), text.help());
        }
    }
}

impl Rule for ImgAlt {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn as_markup_rule(&self) -> Option<&dyn MarkupRule> {
        Some(self)
    }

    fn enter_element<'a>(&self, ctx: &mut LintContext<'a>, element: &ElementNode<'a>) {
        if element.tag != "img" {
            return;
        }

        // Check for alt attribute (static or dynamic)
        let has_alt = element.props.iter().any(|prop| match prop {
            vize_ast::PropNode::Attribute(attr) => attr.name == "alt",
            vize_ast::PropNode::Directive(dir) => {
                if dir.name == "bind" {
                    matches!(
                        &dir.arg,
                        Some(vize_ast::ExpressionNode::Simple(s)) if s.is_static && s.content == "alt"
                    )
                } else {
                    false
                }
            }
        });

        if ImageAltPolicy::for_tag(element.tag).is_missing(has_alt) {
            let text = ImageAltMessages::from_lookup(|key| ctx.t(key));
            ctx.warn_with_help(text.message(), &element.loc, text.help());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::ImgAlt;
    use vize_linter::Linter;
    use vize_linter::RuleRegistry;

    fn create_linter() -> Linter {
        let mut registry = RuleRegistry::new();
        registry.register(Box::new(ImgAlt));
        Linter::with_registry(registry)
    }

    #[test]
    fn test_valid_with_alt() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<img src="/photo.jpg" alt="Photo" />"#, "test.vue");
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_valid_with_empty_alt() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<img src="/decoration.svg" alt="" />"#, "test.vue");
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_invalid_no_alt() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<img src="/photo.jpg" />"#, "test.vue");
        assert_eq!(result.warning_count, 1);
    }

    #[test]
    fn dynamic_argument_is_not_an_alt_attribute() {
        let result =
            create_linter().lint_template(r#"<img src="/a.png" :[alt]="text" />"#, "test.vue");
        assert_eq!(result.warning_count, 1, "{:?}", result.diagnostics);
    }
}
