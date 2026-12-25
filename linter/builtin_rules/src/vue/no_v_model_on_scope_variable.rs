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

use oxc_ast::ast::Expression;
use vize_ast::{DirectiveNode, ElementNode, ExpressionNode};
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::{LintDiagnostic, Severity};
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};
use vize_parser::parser::retain_slot_parameters_in;
use vize_semantic::drawer::{retain_v_for_binding_parameters, retained_binding_declarations};
use vize_shared_lib::{Allocator, cstr};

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
///
/// Read from the binding pattern, so a default value or a property key that
/// spells the same name is never taken for the declaration. Only a reported
/// `v-model` gets here.
fn declaration(source: &str, kind: &str, scope: (u32, u32), name: &str) -> Option<(u32, u32)> {
    let text = source.get(scope.0 as usize..scope.1 as usize)?;
    let allocator = Allocator::default();
    let (retained_loop, retained_slot);
    let (offset, parameters) = if kind == "v-for" {
        retained_loop = retain_v_for_binding_parameters(&allocator, text)?;
        (retained_loop.offset, &retained_loop.parameters)
    } else {
        retained_slot = retain_slot_parameters_in(&allocator, text);
        (0, retained_slot.as_slot_parameters()?.ok()?)
    };
    let rest = parameters.rest.as_ref().map(|rest| &rest.rest.argument);
    let patterns = parameters.items.iter().map(|item| &item.pattern);
    let binding = patterns
        .chain(rest)
        .filter_map(retained_binding_declarations)
        .flatten()
        .find(|binding| binding.name == name)?;
    let base = scope.0 + offset;
    Some((base + binding.span.start, base + binding.span.end))
}

impl Rule for NoVModelOnScopeVariable {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn template_hooks(&self) -> vize_linter_rule::rule::RuleHooks {
        vize_linter_rule::rule::RuleHooks::DIRECTIVE
            .union(vize_linter_rule::rule::RuleHooks::SCOPES)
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
        // A value written with character references has no authored pattern to
        // parse, so its label covers the whole value.
        let (label_start, label_end) = declaration(ctx.source, kind, scope, name).unwrap_or(scope);
        let diagnostic = LintDiagnostic::error(
            META.name,
            cstr!("`{name}` is a read-only `{kind}` binding, so `v-model` cannot assign it"),
            start,
            end,
        )
        .with_help(help)
        .with_label(LABEL, label_start, label_end);
        ctx.report(diagnostic);
    }
}

#[cfg(test)]
mod tests;
