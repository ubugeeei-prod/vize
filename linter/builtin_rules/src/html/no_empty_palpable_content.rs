//! html/no-empty-palpable-content
//!
//! Detect elements that should have visible (palpable) content but are empty.
//! Based on markuplint's `no-empty-palpable-content` rule.
//!
//! Directives known to set the content count as content: `v-html`, `v-text`
//! and vue-i18n's `v-t`. Other custom directives do not, because many only
//! focus or style the element; list the ones that fill content in the
//! `contentDirectives` option.
//!
//! An `aria-label` or `aria-labelledby`, authored or bound, counts too, as do
//! a bound `innerHTML` or `textContent` and the `label` of an `<option>`.
//!
//! ## Examples
//!
//! ### Invalid
//! ```vue
//! <template>
//!   <p></p>
//!   <li></li>
//!   <td></td>
//! </template>
//! ```
//!
//! ### Valid
//! ```vue
//! <template>
//!   <p>text</p>
//!   <li>item</li>
//!   <td>cell</td>
//!   <p v-t="'title'"></p>
//! </template>
//! ```

use vize_ast::{DirectiveNode, ElementNode, ElementType, ExpressionNode, PropNode};
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::Severity;
use vize_linter_rule::html_helpers::{PALPABLE_CONTENT_ELEMENTS, has_palpable_content};
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};

static META: RuleMeta = RuleMeta {
    name: "html/no-empty-palpable-content",
    description: "Disallow empty elements that expect visible content",
    category: RuleCategory::HtmlConformance,
    fixable: false,
    default_severity: Severity::Warning,
};

#[derive(Default)]
/// Implements the `html/no-empty-palpable-content` lint rule.
pub struct NoEmptyPalpableContent;

impl NoEmptyPalpableContent {
    /// Configure exact bare directive names without changing the default rule.
    pub fn with_content_directives(names: Vec<vize_shared_lib::String>) -> impl Rule {
        ContentDirectives { names }
    }
}

/// Whether a bind gives the element a name or its content.
fn is_content_bind(tag: &str, bind: &DirectiveNode<'_>) -> bool {
    let Some(ExpressionNode::Simple(arg)) = &bind.arg else {
        return false;
    };
    let has_modifier = |name: &str| {
        bind.modifiers
            .iter()
            .any(|modifier| modifier.content == name)
    };
    arg.is_static
        && match arg.content {
            // `.prop` writes a property of that name, which is not the ARIA attribute.
            "aria-label" | "aria-labelledby" => !has_modifier("prop"),
            "label" => tag == "option",
            // `.attr` writes an attribute, which leaves the content alone.
            "innerHTML" | "textContent" => !has_modifier("attr"),
            _ => false,
        }
}

/// Whether `option` is a suggestion of a `<datalist>` that shows its value.
///
/// The browser lists the value there, so the text is optional.
fn is_datalist_suggestion(ctx: &LintContext<'_>, option: &ElementNode<'_>) -> bool {
    option.tag == "option"
        && ctx.has_ancestor(|ancestor| ancestor.tag == "datalist")
        && option.props.iter().any(|prop| match prop {
            PropNode::Attribute(attr) => {
                attr.name == "value"
                    && attr
                        .value
                        .as_ref()
                        .is_some_and(|value| !value.content.is_empty())
            }
            PropNode::Directive(dir) => {
                dir.name == "bind"
                    && matches!(
                        &dir.arg,
                        Some(ExpressionNode::Simple(arg)) if arg.is_static && arg.content == "value"
                    )
            }
        })
}

struct ContentDirectives {
    names: Vec<vize_shared_lib::String>,
}

impl Rule for ContentDirectives {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn template_hooks(&self) -> vize_linter_rule::rule::RuleHooks {
        vize_linter_rule::rule::RuleHooks::ELEMENT
    }

    fn enter_element<'a>(&self, ctx: &mut LintContext<'a>, element: &ElementNode<'a>) {
        if element.props.iter().any(|prop| {
            matches!(prop, PropNode::Directive(dir) if self.names.iter().any(|name| name.as_str() == dir.name))
        }) {
            return;
        }
        NoEmptyPalpableContent.enter_element(ctx, element);
    }
}

impl Rule for NoEmptyPalpableContent {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn template_hooks(&self) -> vize_linter_rule::rule::RuleHooks {
        vize_linter_rule::rule::RuleHooks::ELEMENT
    }

    fn enter_element<'a>(&self, ctx: &mut LintContext<'a>, element: &ElementNode<'a>) {
        if element.tag_type == ElementType::Component {
            return;
        }

        let tag = element.tag;
        if !PALPABLE_CONTENT_ELEMENTS.contains(&tag) {
            return;
        }

        // Skip if element has aria-label, a directive known to set its
        // content, or slot. vue-i18n's `v-t` writes the translated message to
        // `textContent` as `v-text` does.
        let has_content_source = element.props.iter().any(|prop| match prop {
            PropNode::Attribute(attr) => {
                attr.name == "aria-label"
                    || attr.name == "aria-labelledby"
                    || (tag == "option"
                        && attr.name == "label"
                        && attr
                            .value
                            .as_ref()
                            .is_some_and(|value| !value.content.is_empty()))
            }
            PropNode::Directive(dir) if dir.name == "bind" => is_content_bind(tag, dir),
            PropNode::Directive(dir) => {
                dir.name == "html" || dir.name == "text" || dir.name == "t" || dir.name == "slot"
            }
        });

        if has_content_source || is_datalist_suggestion(ctx, element) {
            return;
        }

        if !has_palpable_content(element) {
            let message = ctx.t_fmt("html/no-empty-palpable-content.message", &[("tag", tag)]);
            let help = ctx.t("html/no-empty-palpable-content.help");
            ctx.warn_with_help(message, &element.loc, help);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::NoEmptyPalpableContent;
    use vize_linter::Linter;
    use vize_linter::RuleRegistry;

    fn create_linter() -> Linter {
        let mut registry = RuleRegistry::new();
        registry.register(Box::new(NoEmptyPalpableContent));
        Linter::with_registry(registry)
    }

    #[test]
    fn test_valid_with_text() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<p>text</p>"#, "test.vue");
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_valid_with_interpolation() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<p>{{ text }}</p>"#, "test.vue");
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_valid_with_child_element() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<p><span>text</span></p>"#, "test.vue");
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_valid_with_template_child_content() {
        let linter = create_linter();
        let result = linter.lint_template(
            r#"<p><template v-if="ready"><span>text</span></template></p>"#,
            "test.vue",
        );
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_valid_with_aria_label() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<p aria-label="description"></p>"#, "test.vue");
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_valid_with_v_html() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<p v-html="content"></p>"#, "test.vue");
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_valid_with_v_text() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<p v-text="content"></p>"#, "test.vue");
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_valid_with_vue_i18n_v_t() {
        let linter = create_linter();
        for source in [
            r#"<p v-t="'title'"></p>"#,
            r#"<li v-t="{ path: 'menu.home', locale: 'ja' }"></li>"#,
            r#"<td v-t.preserve="'cell'"></td>"#,
        ] {
            let result = linter.lint_template(source, "test.vue");
            assert_eq!(result.warning_count, 0, "{source} must be valid");
        }
    }

    // A custom directive may only focus or style the element, so it does not
    // count as content unless the project configures it.
    #[test]
    fn test_invalid_with_unconfigured_custom_directive() {
        let linter = create_linter();
        for source in [
            r#"<p v-focus></p>"#,
            r#"<p v-tooltip="'hint'"></p>"#,
            r#"<p v-tt="'title'"></p>"#,
        ] {
            let result = linter.lint_template(source, "test.vue");
            assert_eq!(result.warning_count, 1, "{source} must stay reported");
        }
    }

    #[test]
    fn pinned_vue_i18n_v_t_sfc() {
        let linter = create_linter();
        let result = linter.lint_sfc(
            include_str!(
                "../../../../tests/_fixtures/differential/linter/palpable-content-vue-i18n-v-t/Title.vue.txt"
            ),
            "Title.vue",
        );
        let messages: Vec<&str> = result
            .diagnostics
            .iter()
            .map(|diagnostic| diagnostic.message.as_str())
            .collect();
        assert_eq!(
            messages,
            ["<p> element is empty but expects visible content"]
        );
    }

    #[test]
    fn pinned_bound_content_attributes_sfc() {
        let source = include_str!(
            "../../../../tests/_fixtures/differential/linter/palpable-content-bound-attributes/Case.vue.txt"
        );
        let result = create_linter().lint_sfc(source, "Case.vue");
        let reported: Vec<&str> = result
            .diagnostics
            .iter()
            .filter_map(|diagnostic| source.get(diagnostic.start as usize..))
            .filter_map(|element| element.lines().next())
            .collect();
        assert_eq!(
            reported,
            [
                r#"<option label="" value="3"></option>"#,
                r#"<dt label="One"></dt>"#,
                r#"<dd :[name]="value"></dd>"#,
                r#"<figcaption :title="hint"></figcaption>"#,
                r#"<p :textContent.attr="text"></p>"#,
                r#"<p :innerHTML.attr="html"></p>"#,
                r#"<p :aria-label.prop="label"></p>"#,
                r#"<p .aria-labelledby="titleId"></p>"#,
            ]
        );
    }

    #[test]
    fn test_valid_div_empty() {
        let linter = create_linter();
        // div is NOT in palpable content elements
        let result = linter.lint_template(r#"<div></div>"#, "test.vue");
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_invalid_empty_p() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<p></p>"#, "test.vue");
        assert_eq!(result.warning_count, 1);
    }

    #[test]
    fn test_invalid_whitespace_only_p() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<p>   </p>"#, "test.vue");
        assert_eq!(result.warning_count, 1);
    }

    #[test]
    fn test_invalid_empty_li() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<ul><li></li></ul>"#, "test.vue");
        assert_eq!(result.warning_count, 1);
    }

    #[test]
    fn test_invalid_empty_td() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<table><tr><td></td></tr></table>"#, "test.vue");
        assert_eq!(result.warning_count, 1);
    }

    #[test]
    fn test_invalid_empty_option() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<select><option></option></select>"#, "test.vue");
        assert_eq!(result.warning_count, 1);
    }

    #[test]
    fn a_datalist_option_can_show_its_value() {
        let linter = create_linter();
        for (template, expected) in [
            (r#"<datalist><option value="a"></option></datalist>"#, 0),
            (r#"<datalist><option value="a" /></datalist>"#, 0),
            (
                r#"<datalist><option v-for="i in items" :key="i" :value="i" /></datalist>"#,
                0,
            ),
            (
                r#"<datalist><template v-if="a"><option :value="a" /></template></datalist>"#,
                0,
            ),
            (r#"<datalist><option></option></datalist>"#, 1),
            (r#"<datalist><option value=""></option></datalist>"#, 1),
            (r#"<datalist><option :[name]="a"></option></datalist>"#, 1),
            (r#"<select><option value="a"></option></select>"#, 1),
        ] {
            let source = vize_shared_lib::cstr!("<template>{template}</template>");
            let result = linter.lint_sfc(&source, "test.vue");
            assert_eq!(result.warning_count, expected, "{template}");
        }
    }
}
