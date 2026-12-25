//! `vue/no-restricted-static-attribute`.

use vize_ast::RootNode;
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::Severity;
use vize_linter_rule::ir::TemplateSyntax;
use vize_linter_rule::markup::surface_source::DecodedSource;
use vize_linter_rule::markup::{MarkupContext, MarkupDocument, MarkupRule, MarkupTraversal};
use vize_linter_rule::name_patterns::NameMatcher;
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};
use vize_shared_lib::config::{RestrictedStaticAttributes, RestrictedStaticValue};
use vize_shared_lib::{String, cstr};

use super::report_template;

mod native;

static META: RuleMeta = RuleMeta {
    name: "vue/no-restricted-static-attribute",
    description: "disallow specific attribute",
    category: RuleCategory::Recommended,
    fixable: false,
    default_severity: Severity::Warning,
};

/// `vue/no-restricted-static-attribute`.
#[derive(Default)]
pub struct NoRestrictedStaticAttribute {
    restrictions: Vec<Restriction>,
    needs_value: bool,
}

struct Restriction {
    key: NameMatcher,
    value: Option<ValueRestriction>,
    element: Option<NameMatcher>,
    message: Option<String>,
}

enum ValueRestriction {
    Boolean,
    Pattern(NameMatcher),
}

impl NoRestrictedStaticAttribute {
    pub fn from_options(options: &RestrictedStaticAttributes) -> Self {
        let restrictions: Vec<_> = options
            .restrictions()
            .into_iter()
            .map(|spec| Restriction {
                key: NameMatcher::new(&[spec.key]),
                value: spec.value.and_then(|value| match value {
                    RestrictedStaticValue::Boolean(true) => Some(ValueRestriction::Boolean),
                    RestrictedStaticValue::Pattern(pattern) if !pattern.is_empty() => {
                        Some(ValueRestriction::Pattern(NameMatcher::new(&[pattern])))
                    }
                    _ => None,
                }),
                element: spec
                    .element
                    .filter(|tag| !tag.is_empty())
                    .map(|tag| NameMatcher::new(&[tag])),
                message: spec.message.filter(|message| !message.is_empty()),
            })
            .collect();
        let needs_value = restrictions
            .iter()
            .any(|restriction| restriction.value.is_some());
        Self {
            restrictions,
            needs_value,
        }
    }
}

impl Rule for NoRestrictedStaticAttribute {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn run_on_template<'a>(&self, ctx: &mut LintContext<'a>, root: &RootNode<'a>) {
        self.check_document(ctx, &MarkupDocument::new(root, TemplateSyntax::Vue));
    }

    fn as_markup_rule(&self) -> Option<&dyn MarkupRule> {
        Some(self)
    }

    fn as_native_template_rule(
        &self,
    ) -> Option<&dyn vize_linter_rule::native::template::NativeTemplateRule> {
        Some(self)
    }

    fn jsx_needs_lowering(&self) -> bool {
        true
    }
}

impl NoRestrictedStaticAttribute {
    fn message_for(
        &self,
        name: &str,
        value: Option<&str>,
        tag: &str,
        already_decoded: bool,
    ) -> Option<String> {
        let decoded = (self.needs_value && !already_decoded)
            .then(|| value.map(DecodedSource::attribute_text))
            .flatten();
        let value = decoded.as_ref().map(DecodedSource::text).or(value);
        let restriction = self.restrictions.iter().find(|restriction| {
            restriction.key.matches(name)
                && restriction
                    .element
                    .as_ref()
                    .is_none_or(|element| element.matches(tag))
                && restriction
                    .value
                    .as_ref()
                    .is_none_or(|wanted| match wanted {
                        ValueRestriction::Boolean => value.is_none_or(|value| value == name),
                        ValueRestriction::Pattern(pattern) => {
                            value.is_some_and(|value| pattern.matches(value))
                        }
                    })
        })?;
        if let Some(message) = &restriction.message {
            return Some(message.clone());
        }
        let value = if restriction.value.is_some() {
            value.map_or_else(
                || String::from("` set to `true"),
                |value| cstr!("=\"{value}\""),
            )
        } else {
            String::default()
        };
        let element = if restriction.element.is_some() {
            cstr!(" on `<{tag}>`")
        } else {
            String::default()
        };
        Some(cstr!("Using `{name}{value}`{element} is not allowed."))
    }

    fn check_document(&self, ctx: &mut LintContext<'_>, document: &MarkupDocument<'_>) {
        if self.restrictions.is_empty() {
            return;
        }
        let mut findings = Vec::new();
        document.walk_lint_headers(&mut |element| {
            element.walk_static_attributes(ctx.source, &mut |attribute| {
                let Some(message) = self.message_for(
                    attribute.name,
                    attribute.value,
                    element.tag(),
                    attribute.value_is_decoded,
                ) else {
                    return;
                };
                let span = if attribute.name_range.end > attribute.name_range.start {
                    attribute.name_range
                } else {
                    attribute.range
                };
                findings.push((message, span.start, span.end));
            });
        });
        report_template(ctx, META.name, findings);
    }
}

impl MarkupRule for NoRestrictedStaticAttribute {
    fn name(&self) -> &'static str {
        META.name
    }

    fn traversal(&self) -> MarkupTraversal {
        MarkupTraversal::Document
    }

    fn retains_original_jsx_template_phase(&self) -> bool {
        true
    }

    fn enter_document(&self, ctx: &mut MarkupContext<'_, '_>, document: &MarkupDocument) {
        self.check_document(ctx.lint(), document);
    }
}

#[cfg(test)]
mod option_tests;
