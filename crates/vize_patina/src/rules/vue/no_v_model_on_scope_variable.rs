//! vue/no-v-model-on-scope-variable
//!
//! Disallow `v-model` on a binding that `v-for` or `v-slot` introduces.
//!
//! `v-model` assigns its target. A `v-for` alias and a slot prop are parameters
//! of the generated render function, so the assignment cannot reach the list or
//! the slot owner, and the Vue compiler rejects it. A member of the binding,
//! such as `item.name`, is writable and stays allowed.
//!
//! The rule is opt-in and is not part of any preset.
//!
//! ## Examples
//!
//! ### Invalid
//! ```vue
//! <input v-for="item in items" v-model="item">
//! <Field v-slot="{ value }"><input v-model="value"></Field>
//! ```
//!
//! ### Valid
//! ```vue
//! <input v-for="(item, index) in items" v-model="items[index]">
//! <input v-for="item in items" v-model="item.name">
//! ```

use crate::context::LintContext;
use crate::diagnostic::{LintDiagnostic, Severity};
use crate::rule::{Rule, RuleCategory, RuleMeta};
use oxc_ast::ast::Expression;
use vize_l0::cstr;
use vize_relief::{DirectiveNode, ElementNode, ExpressionNode};

static META: RuleMeta = RuleMeta {
    name: "vue/no-v-model-on-scope-variable",
    description: "Disallow `v-model` on a `v-for` or `v-slot` variable",
    category: RuleCategory::Essential,
    fixable: false,
    default_severity: Severity::Error,
};

const LABEL: &str = "declared here";
const FOR_HELP: &str = "Update the source value instead: bind an entry of the list through its index, or a property of the item.";
const SLOT_HELP: &str = "Update the source value instead: bind state the slot owner can write, or listen for an update event it exposes.";

/// Disallow `v-model` on a `v-for` or `v-slot` variable.
pub struct NoVModelOnScopeVariable;

/// The identifier a `v-model` assigns, through parentheses and TypeScript
/// assertions. A member or any other target has none.
fn assigned_identifier<'a>(expression: &'a Expression<'a>) -> Option<(&'a str, oxc_span::Span)> {
    match expression {
        Expression::Identifier(identifier) => Some((identifier.name.as_str(), identifier.span)),
        Expression::ParenthesizedExpression(inner) => assigned_identifier(&inner.expression),
        Expression::TSNonNullExpression(inner) => assigned_identifier(&inner.expression),
        Expression::TSAsExpression(inner) => assigned_identifier(&inner.expression),
        Expression::TSSatisfiesExpression(inner) => assigned_identifier(&inner.expression),
        Expression::TSTypeAssertion(inner) => assigned_identifier(&inner.expression),
        _ => None,
    }
}

/// Where `scope`, the authored value of a `v-for` or `v-slot`, declares `name`.
fn declaration(source: &str, scope: (u32, u32), name: &str) -> Option<(u32, u32)> {
    let text = source.get(scope.0 as usize..scope.1 as usize)?;
    let is_word = |c: char| c.is_alphanumeric() || matches!(c, '_' | '$');
    text.match_indices(name).find_map(|(at, _)| {
        let (before, after) = (text.get(..at)?, text.get(at + name.len()..)?);
        let bounded = !before.chars().next_back().is_some_and(is_word)
            && !after.chars().next().is_some_and(is_word);
        // `{ value: item }` declares `item`; `value` is only a property key.
        let is_key = after.trim_start().starts_with(':');
        let start = scope.0 + u32::try_from(at).ok()?;
        (bounded && !is_key).then_some((start, start + u32::try_from(name.len()).ok()?))
    })
}

impl Rule for NoVModelOnScopeVariable {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn template_hooks(&self) -> crate::rule::RuleHooks {
        crate::rule::RuleHooks::DIRECTIVE
    }

    fn check_directive<'a>(
        &self,
        ctx: &mut LintContext<'a>,
        _element: &ElementNode<'a>,
        directive: &DirectiveNode<'a>,
    ) {
        if directive.name != "model" {
            return;
        }
        let Some(ExpressionNode::Simple(target)) = &directive.exp else {
            return;
        };
        let Some(retained) = target.js_ast.and_then(|ast| ast.as_expression()) else {
            return;
        };
        let Some((name, span)) = assigned_identifier(retained.ast) else {
            return;
        };
        let Some((kind, scope)) = ctx.template_scope_of(name) else {
            return;
        };

        // Point at the identifier when the node text is the authored text.
        let (start, end) = (
            target.loc.span.start + span.start,
            target.loc.span.start + span.end,
        );
        let (start, end) = if ctx.source.get(start as usize..end as usize) == Some(name) {
            (start, end)
        } else {
            (target.loc.span.start, target.loc.span.end)
        };
        let help = if kind == "v-for" { FOR_HELP } else { SLOT_HELP };
        let mut diagnostic = LintDiagnostic::error(
            META.name,
            cstr!("`{name}` is a read-only `{kind}` binding, so `v-model` cannot assign it"),
            start,
            end,
        )
        .with_help(help);
        if let Some((start, end)) = declaration(ctx.source, scope, name) {
            diagnostic = diagnostic.with_label(LABEL, start, end);
        }
        ctx.report(diagnostic);
    }
}

#[cfg(test)]
mod tests;
