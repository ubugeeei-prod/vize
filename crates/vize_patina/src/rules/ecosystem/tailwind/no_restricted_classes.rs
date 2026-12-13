//! ecosystem/tailwind-no-restricted-classes
//!
//! Report class tokens matching project patterns, including variant prefixes.
//! Patterns use Rust regular expressions. Use anchors for an exact match.
//!
//! ## Examples
//!
//! ### Invalid
//! ```vue
//! <template>
//!   <div class="flex text-red-500">Notice</div>
//! </template>
//! ```
//!
//! ### Valid
//! ```vue
//! <template>
//!   <div class="flex text-current">Notice</div>
//! </template>
//! ```

use super::class_lists::{self, ClassList};
use super::settings::TailwindConfig;
use crate::context::LintContext;
use crate::diagnostic::{LintDiagnostic, Severity};
use crate::ir::TemplateSyntax;
use crate::markup::{MarkupContext, MarkupDocument, MarkupRule, MarkupTraversal};
use crate::rule::{Rule, RuleCategory, RuleHooks, RuleMeta};
use regex::Regex;
use std::sync::Once;
use vize_l0::{String, cstr};
use vize_relief::RootNode;

pub(super) static META: RuleMeta = RuleMeta {
    name: "ecosystem/tailwind-no-restricted-classes",
    description: "Disallow Tailwind CSS classes matching configured patterns",
    category: RuleCategory::Ecosystem,
    fixable: false,
    default_severity: Severity::Warning,
};

/// Implements the opt-in class restriction rule.
#[derive(Default)]
pub struct TailwindNoRestrictedClasses {
    config: TailwindConfig,
    patterns: Vec<(Regex, Option<String>)>,
    invalid: Vec<String>,
    reported: Once,
}

impl TailwindNoRestrictedClasses {
    pub(super) fn configured(
        config: TailwindConfig,
        restrictions: &[vize_l0::config::TailwindRestriction],
    ) -> Self {
        let mut rule = Self {
            config,
            ..Self::default()
        };
        for item in restrictions {
            match Regex::new(&item.pattern) {
                Ok(pattern) => rule.patterns.push((pattern, item.message.clone())),
                Err(_) => rule.invalid.push(item.pattern.clone()),
            }
        }
        rule
    }

    fn check(&self, ctx: &mut LintContext<'_>, document: &MarkupDocument<'_>) {
        if !document.is_template() {
            return;
        }
        self.reported.call_once(|| {
            for pattern in &self.invalid {
                ctx.report(LintDiagnostic::warn(
                    ctx.current_rule,
                    cstr!("Invalid Tailwind restriction pattern `{pattern}`"),
                    0,
                    0,
                ));
            }
        });
        if self.patterns.is_empty() {
            return;
        }
        let mut lists = Vec::new();
        document.walk_elements(&mut |element| {
            class_lists::collect_with_static(
                ctx.source,
                &element,
                &self.config.callees,
                &mut lists,
                class_lists::authored_static_class,
            );
        });
        for list in lists {
            if list.attribute && list.text.contains('&') {
                decoded_classes(&list, |start, end, class| {
                    self.report(ctx, list.range(start, end), class)
                });
            } else {
                for (start, class) in list.complete_classes() {
                    self.report(ctx, list.range(start, start + class.len()), class);
                }
            }
        }
    }

    fn report(&self, ctx: &mut LintContext<'_>, range: crate::ir::ByteRange, class: &str) {
        let Some((_, message)) = self
            .patterns
            .iter()
            .find(|(pattern, _)| pattern.is_match(class))
        else {
            return;
        };
        let mut diagnostic = LintDiagnostic::warn(
            ctx.current_rule,
            cstr!("Restricted Tailwind CSS class `{class}`"),
            range.start,
            range.end,
        );
        if let Some(message) = message
            && let Some(help) = ctx.help_level().process(&message.replace("$0", class))
        {
            diagnostic = diagnostic.with_help(help);
        }
        ctx.report(diagnostic);
    }
}

// Decode only for matching. Every diagnostic still covers the original bytes,
// including when an encoded space separates two tokens.
fn decoded_classes(list: &ClassList<'_>, mut visit: impl FnMut(usize, usize, &str)) {
    use vize_l1::markup::entity::{EntityContext, decode_one};
    let mut token = String::default();
    let mut start = 0;
    let mut offset = 0;
    while let Some(rest) = list.text.get(offset..).filter(|rest| !rest.is_empty()) {
        let mut accept = |ch: char| {
            if ch.is_ascii_whitespace() {
                if !token.is_empty() {
                    visit(start, offset, &token);
                    token.clear();
                }
            } else {
                if token.is_empty() {
                    start = offset;
                }
                token.push(ch);
            }
        };
        if let Some((entity, len)) = decode_one(rest.as_bytes(), EntityContext::Attribute) {
            entity.for_each(accept);
            offset += len;
        } else if let Some(ch) = rest.chars().next() {
            accept(ch);
            offset += ch.len_utf8();
        }
    }
    if !token.is_empty() {
        visit(start, offset, &token);
    }
}

impl MarkupRule for TailwindNoRestrictedClasses {
    fn name(&self) -> &'static str {
        META.name
    }

    fn traversal(&self) -> MarkupTraversal {
        MarkupTraversal::Document
    }

    fn enter_document(&self, ctx: &mut MarkupContext<'_, '_>, document: &MarkupDocument) {
        self.check(ctx.lint(), document);
    }
}

impl Rule for TailwindNoRestrictedClasses {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn template_hooks(&self) -> RuleHooks {
        RuleHooks::TEMPLATE
    }

    fn as_markup_rule(&self) -> Option<&dyn MarkupRule> {
        Some(self)
    }

    fn run_on_template<'a>(&self, ctx: &mut LintContext<'a>, root: &RootNode<'a>) {
        self.check(ctx, &MarkupDocument::new(root, TemplateSyntax::Vue));
    }
}

#[cfg(test)]
mod tests;
