//! Restricted `v-bind` arguments.

use super::shared::static_argument;
use vize_ast::{DirectiveNode, ElementNode};
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::Severity;
use vize_linter_rule::ir::ByteRange;
use vize_linter_rule::name_patterns::NameMatcher;
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};
use vize_shared_lib::{String, config::RestrictedVBind, cstr};

static META: RuleMeta = RuleMeta {
    name: "vue/no-restricted-v-bind",
    description: "Disallow restricted v-bind arguments",
    category: RuleCategory::Recommended,
    fixable: false,
    default_severity: Severity::Warning,
};

/// `vue/no-restricted-v-bind`; the default rejects `:v-*` attributes.
#[derive(Default)]
pub struct NoRestrictedVBind {
    restrictions: Vec<Restriction>,
}

#[expect(
    non_upper_case_globals,
    reason = "preserve the public unit-like rule value"
)]
/// The unconfigured rule.
pub const NoRestrictedVBind: NoRestrictedVBind = NoRestrictedVBind {
    restrictions: Vec::new(),
};

struct Restriction {
    argument: Option<NameMatcher>,
    element: Option<NameMatcher>,
    modifiers: Vec<String>,
    message: Option<String>,
}

impl NoRestrictedVBind {
    pub fn from_options(options: &RestrictedVBind) -> Self {
        let matcher = |pattern| NameMatcher::new(&[pattern]);
        Self {
            restrictions: options
                .restrictions()
                .into_iter()
                .map(|spec| Restriction {
                    argument: spec.argument.map(matcher),
                    element: spec.element.filter(|tag| !tag.is_empty()).map(matcher),
                    modifiers: spec.modifiers,
                    message: spec.message.filter(|message| !message.is_empty()),
                })
                .collect(),
        }
    }
}

impl Restriction {
    fn message(&self, tag: &str, argument: Option<&str>, shorthand: bool) -> String {
        if let Some(message) = &self.message {
            return message.clone();
        }
        let mut key = String::from(if shorthand { "" } else { "v-bind" });
        if let Some(name) = argument {
            key.push(':');
            key.push_str(name);
        }
        for modifier in &self.modifiers {
            key.push('.');
            key.push_str(modifier);
        }
        if self.element.is_some() {
            cstr!("Using `{key}` on `<{tag}>` is not allowed.")
        } else {
            cstr!("Using `{key}` is not allowed.")
        }
    }
}

impl Rule for NoRestrictedVBind {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn check_directive<'a>(
        &self,
        ctx: &mut LintContext<'a>,
        element: &ElementNode<'a>,
        directive: &DirectiveNode<'a>,
    ) {
        if directive.name != "bind" {
            return;
        }
        let argument = static_argument(directive);
        // Dynamic arguments are neither a static name nor an argumentless spread.
        if directive.arg.is_some() && argument.is_none() {
            return;
        }
        let restriction = if self.restrictions.is_empty() {
            if !argument.is_some_and(|name| name.starts_with("v-")) {
                return;
            }
            None
        } else {
            let Some(found) = self.restrictions.iter().find(|entry| {
                let matches = match (&entry.argument, argument) {
                    (Some(pattern), Some(name)) => pattern.matches(name),
                    (None, None) => true,
                    _ => false,
                };
                matches
                    && entry
                        .element
                        .as_ref()
                        .is_none_or(|pattern| pattern.matches(element.tag))
                    && entry.modifiers.iter().all(|wanted| {
                        directive
                            .modifiers
                            .iter()
                            .any(|modifier| modifier.content == wanted.as_str())
                    })
            }) else {
                return;
            };
            Some(found)
        };

        // Only the key belongs to the diagnostic, even for a custom message.
        let start = directive.loc.span.start;
        let end = directive.loc.span.end;
        let attribute = ctx.source.get(start as usize..end as usize);
        let key_end = attribute
            .and_then(|text| text.find(|c: char| c == '=' || c.is_ascii_whitespace()))
            .map_or(end, |length| start + length as u32);
        let range = ByteRange::new(start, key_end);
        if let Some(entry) = restriction {
            let shorthand = attribute.is_some_and(|text| text.starts_with(':'));
            ctx.warn_at(entry.message(element.tag, argument, shorthand), range);
        } else {
            ctx.warn_at_with_help(
                "Using `:v-*` is not allowed",
                range,
                "Remove `:` and use the attribute as a directive",
            );
        }
    }
}
