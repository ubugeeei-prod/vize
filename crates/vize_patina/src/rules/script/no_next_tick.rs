//! script/no-next-tick
//!
//! Disallow `nextTick()` in Vapor-oriented components.
//!
//! Vapor-oriented code should avoid DOM-flush timing dependencies. `nextTick()`
//! and `this.$nextTick()` are migration smells because they usually indicate the
//! component still depends on VDOM-style post-render scheduling.
//!
//! ## Examples
//!
//! ### Invalid
//! ```ts
//! import { nextTick } from 'vue'
//!
//! await nextTick()
//! this.$nextTick(() => focusInput())
//! ```
//!
//! ### Valid
//! ```ts
//! import { onMounted } from 'vue'
//!
//! onMounted(() => {
//!   focusInput()
//! })
//! ```

use super::{ScriptLintResult, ScriptRule, ScriptRuleMeta, SfcScriptContext};
use crate::diagnostic::{LintDiagnostic, Severity};
use crate::script_pass::{NodeRule, PassRule, ScriptPass, TypeSyntax, Walk};
use oxc_ast::ast::{CallExpression, Expression, ImportDeclarationSpecifier, Program};
use oxc_ast::{AstKind, AstType};
use oxc_span::{GetSpan, Span};
use vize_l0::{CompactString, FxHashSet};

static META: ScriptRuleMeta = ScriptRuleMeta {
    name: "script/no-next-tick",
    description: "Disallow nextTick() usage in Vapor-oriented components",
    default_severity: Severity::Error,
};

/// Disallow nextTick()
pub struct NoNextTick;

impl ScriptRule for NoNextTick {
    // A local alias still spells the exported name at its import. Escaped
    // identifiers take the full visitor in the authored-program runner.
    super::rule_with_authored_spelling!(META, "nextTick");

    #[inline]
    fn uses_ast(&self) -> bool {
        true
    }

    #[inline]
    fn check_program<'a>(
        &self,
        program: &'a Program<'a>,
        _source: &str,
        offset: usize,
        result: &mut ScriptLintResult,
    ) {
        ScriptPass::check(NoNextTickPass::new(offset), program, result);
    }

    fn pass_rule<'a>(
        &'a self,
        _program: &'a Program<'a>,
        _source: &'a str,
        offset: usize,
        _sfc: SfcScriptContext<'a>,
    ) -> Option<PassRule<'a>> {
        Some(NoNextTickPass::new(offset).into())
    }
}

pub(crate) struct NoNextTickPass {
    offset: usize,
    imported_aliases: FxHashSet<CompactString>,
}

impl NoNextTickPass {
    fn new(offset: usize) -> Self {
        Self {
            offset,
            imported_aliases: FxHashSet::default(),
        }
    }
}

impl<'a> NodeRule<'a> for NoNextTickPass {
    const ENTER: &'static [AstType] = &[AstType::ImportDeclaration, AstType::CallExpression];
    const TYPES: TypeSyntax = TypeSyntax::RuntimeOnly;

    fn enter(&mut self, kind: AstKind<'a>, result: &mut ScriptLintResult) -> Walk {
        match kind {
            AstKind::ImportDeclaration(it) => self.import_declaration(it, result),
            AstKind::CallExpression(it) => self.call_expression(it, result),
            _ => {}
        }
        Walk::Children
    }
}

impl NoNextTickPass {
    fn import_declaration(
        &mut self,
        it: &oxc_ast::ast::ImportDeclaration<'_>,
        result: &mut ScriptLintResult,
    ) {
        if it.source.value.as_str() == "vue"
            && let Some(specifiers) = &it.specifiers
        {
            for specifier in specifiers {
                let ImportDeclarationSpecifier::ImportSpecifier(specifier) = specifier else {
                    continue;
                };

                if specifier.imported.name().as_str() != "nextTick" {
                    continue;
                }

                self.imported_aliases
                    .insert(CompactString::new(specifier.local.name.as_str()));
                self.push_diagnostic(
                        result,
                        specifier.local.span,
                        "nextTick import is not supported in Vapor-oriented components",
                        "Remove nextTick() usage and rely on explicit lifecycle boundaries like onMounted() or direct reactive flow instead.",
                    );
            }
        }
    }

    fn call_expression(&self, it: &CallExpression<'_>, result: &mut ScriptLintResult) {
        if let Some(span) = next_tick_call_span(it, &self.imported_aliases) {
            self.push_diagnostic(
                result,
                span,
                "nextTick() is not supported in Vapor-oriented components",
                "Avoid post-render scheduling with nextTick(). Prefer onMounted(), template refs, or a control flow that does not depend on a DOM flush boundary.",
            );
        }
    }

    fn push_diagnostic(
        &self,
        result: &mut ScriptLintResult,
        span: Span,
        message: &'static str,
        help: &'static str,
    ) {
        let start = self.offset as u32 + span.start;
        let end = self.offset as u32 + span.end;
        result
            .add_diagnostic(LintDiagnostic::error(META.name, message, start, end).with_help(help));
    }
}

fn next_tick_call_span(
    call: &CallExpression<'_>,
    imported_aliases: &FxHashSet<CompactString>,
) -> Option<Span> {
    match &call.callee {
        Expression::Identifier(identifier) => {
            let name = identifier.name.as_str();
            if name == "nextTick" || name == "$nextTick" || imported_aliases.contains(name) {
                return Some(identifier.span);
            }
            None
        }
        expression if expression.is_member_expression() => expression
            .as_member_expression()
            .and_then(|member| member.static_property_name())
            .filter(|name| *name == "$nextTick")
            .map(|_| expression.span()),
        Expression::ParenthesizedExpression(paren) => {
            next_tick_expression_span(&paren.expression, imported_aliases)
        }
        Expression::TSAsExpression(ts_as) => {
            next_tick_expression_span(&ts_as.expression, imported_aliases)
        }
        Expression::TSSatisfiesExpression(ts_satisfies) => {
            next_tick_expression_span(&ts_satisfies.expression, imported_aliases)
        }
        Expression::TSNonNullExpression(ts_non_null) => {
            next_tick_expression_span(&ts_non_null.expression, imported_aliases)
        }
        _ => None,
    }
}

fn next_tick_expression_span(
    expression: &Expression<'_>,
    imported_aliases: &FxHashSet<CompactString>,
) -> Option<Span> {
    match expression {
        Expression::Identifier(identifier) => {
            let name = identifier.name.as_str();
            if name == "nextTick" || name == "$nextTick" || imported_aliases.contains(name) {
                Some(identifier.span)
            } else {
                None
            }
        }
        member if member.is_member_expression() => member
            .as_member_expression()
            .and_then(|member| member.static_property_name())
            .filter(|name| *name == "$nextTick")
            .map(|_| member.span()),
        Expression::ParenthesizedExpression(paren) => {
            next_tick_expression_span(&paren.expression, imported_aliases)
        }
        Expression::TSAsExpression(ts_as) => {
            next_tick_expression_span(&ts_as.expression, imported_aliases)
        }
        Expression::TSSatisfiesExpression(ts_satisfies) => {
            next_tick_expression_span(&ts_satisfies.expression, imported_aliases)
        }
        Expression::TSNonNullExpression(ts_non_null) => {
            next_tick_expression_span(&ts_non_null.expression, imported_aliases)
        }
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::{NoNextTick, ScriptLintResult, ScriptRule};

    #[test]
    fn test_valid_without_next_tick() {
        let source = r#"
import { onMounted } from 'vue'
onMounted(() => focusInput())
"#;
        let rule = NoNextTick;
        let mut result = ScriptLintResult::default();
        rule.check(source, 0, &mut result);
        assert_eq!(result.error_count, 0);
    }

    #[test]
    fn test_invalid_import_and_usage() {
        let source = r#"
import { nextTick } from 'vue'
await nextTick()
"#;
        let rule = NoNextTick;
        let mut result = ScriptLintResult::default();
        rule.check(source, 0, &mut result);
        assert_eq!(result.error_count, 2);
    }

    #[test]
    fn test_invalid_aliased_import_usage() {
        let source = r#"
import { nextTick as afterRender } from 'vue'
await afterRender()
"#;
        let rule = NoNextTick;
        let mut result = ScriptLintResult::default();
        rule.check(source, 0, &mut result);
        assert_eq!(result.error_count, 2);
    }

    #[test]
    fn test_invalid_instance_next_tick() {
        let source = "this.$nextTick(() => focusInput())";
        let rule = NoNextTick;
        let mut result = ScriptLintResult::default();
        rule.check(source, 0, &mut result);
        assert_eq!(result.error_count, 1);
    }

    #[test]
    fn test_invalid_nuxt_auto_import_style_call() {
        let source = "void nextTick(() => focusInput())";
        let rule = NoNextTick;
        let mut result = ScriptLintResult::default();
        rule.check(source, 0, &mut result);
        assert_eq!(result.error_count, 1);
    }
}
