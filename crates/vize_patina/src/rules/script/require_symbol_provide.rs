//! script/require-symbol-provide
//!
//! Recommend using Symbol as injection key for provide/inject.
//!
//! Using Symbol keys for provide/inject avoids naming collisions and makes
//! the dependency injection more explicit and type-safe.
//!
//! ## Examples
//!
//! ### Invalid
//! ```ts
//! // String keys can collide
//! provide('user', user)
//! const user = inject('user')
//!
//! // Magic strings are error-prone
//! provide('theme', { dark: true })
//! ```
//!
//! ### Valid
//! ```ts
//! // Define injection key with Symbol
//! export const UserKey: InjectionKey<User> = Symbol('user')
//!
//! // Provide with Symbol
//! provide(UserKey, user)
//!
//! // Inject with Symbol
//! const user = inject(UserKey)
//! ```

use crate::diagnostic::{LintDiagnostic, Severity};
use crate::script_pass::{NodeRule, PassRule, ScriptPass, TypeSyntax, Walk};
use oxc_ast::ast::{Argument, CallExpression, Expression, Program};
use oxc_ast::{AstKind, AstType};
use oxc_span::{GetSpan, Span};

use super::{ScriptLintResult, ScriptRule, ScriptRuleMeta, SfcScriptContext};

static META: ScriptRuleMeta = ScriptRuleMeta {
    name: "script/require-symbol-provide",
    description: "Recommend using Symbol as injection key for provide/inject",
    default_severity: Severity::Warning,
};

/// Require Symbol for provide/inject keys
pub struct RequireSymbolProvide;

impl ScriptRule for RequireSymbolProvide {
    fn meta(&self) -> &'static ScriptRuleMeta {
        &META
    }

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
        ScriptPass::check(
            RequireSymbolProvideVisitor {
                offset,
                result: ScriptLintResult::default(),
            },
            program,
            result,
        );
    }

    fn pass_rule<'a>(
        &'a self,
        _program: &'a Program<'a>,
        _source: &'a str,
        offset: usize,
        _sfc: SfcScriptContext<'a>,
    ) -> Option<PassRule<'a>> {
        Some(
            RequireSymbolProvideVisitor {
                offset,
                result: ScriptLintResult::default(),
            }
            .into(),
        )
    }
}

pub(crate) struct RequireSymbolProvideVisitor {
    offset: usize,
    result: ScriptLintResult,
}

impl<'a> RequireSymbolProvideVisitor {
    fn on_call_expression(&mut self, it: &CallExpression<'a>) {
        if let Some(span) = string_key_provide_inject_span(it) {
            let start = self.offset as u32 + span.start;
            let end = self.offset as u32 + span.end;
            self.result.add_diagnostic(
                LintDiagnostic::warn(
                    META.name,
                    "Consider using a Symbol key instead of a string literal",
                    start,
                    end,
                )
                .with_help(
                    "Define an InjectionKey with Symbol: \
                     `export const MyKey: InjectionKey<MyType> = Symbol('myKey')`",
                ),
            );
        }
    }
}

impl<'a> NodeRule<'a> for RequireSymbolProvideVisitor {
    const ENTER: &'static [AstType] = &[AstType::CallExpression];
    const TYPES: TypeSyntax = TypeSyntax::RuntimeOnly;

    fn enter(&mut self, kind: AstKind<'a>, _result: &mut ScriptLintResult) -> Walk {
        if let AstKind::CallExpression(it) = kind {
            self.on_call_expression(it);
        }
        Walk::Children
    }

    fn finish(&mut self, result: &mut ScriptLintResult) {
        result.extend(std::mem::take(&mut self.result));
    }
}

fn string_key_provide_inject_span(call: &CallExpression<'_>) -> Option<Span> {
    let argument = call.arguments.first()?;
    match &call.callee {
        Expression::Identifier(identifier)
            if matches!(identifier.name.as_str(), "provide" | "inject") =>
        {
            is_static_string_argument(argument).then(|| argument.span())
        }
        _ => None,
    }
}

fn is_static_string_argument(argument: &Argument<'_>) -> bool {
    match argument {
        Argument::StringLiteral(_) => true,
        Argument::TemplateLiteral(template) => template.single_quasi().is_some(),
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::RequireSymbolProvide;
    use crate::rules::script::ScriptLinter;

    fn create_linter() -> ScriptLinter {
        let mut linter = ScriptLinter::new();
        linter.add_rule(Box::new(RequireSymbolProvide));
        linter
    }

    #[test]
    fn test_valid_symbol_provide() {
        let linter = create_linter();
        let result = linter.lint("provide(UserKey, user)", 0);
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_valid_symbol_inject() {
        let linter = create_linter();
        let result = linter.lint("const user = inject(UserKey)", 0);
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_invalid_string_provide() {
        let linter = create_linter();
        let result = linter.lint("provide('user', userData)", 0);
        assert_eq!(result.warning_count, 1);
        insta::assert_debug_snapshot!(result.diagnostics);
    }

    #[test]
    fn test_invalid_string_inject() {
        let linter = create_linter();
        let result = linter.lint("const user = inject('user')", 0);
        assert_eq!(result.warning_count, 1);
        assert_eq!(result.diagnostics[0].start, 20);
        assert_eq!(result.diagnostics[0].end, 26);
    }

    #[test]
    fn test_reports_generic_inject_string_key() {
        let linter = create_linter();
        let source = r#"const items = inject<Ref<string[]>>("items")"#;
        let result = linter.lint(source, 0);
        assert_eq!(result.warning_count, 1);
        let diagnostic = &result.diagnostics[0];
        assert_eq!(
            &source[diagnostic.start as usize..diagnostic.end as usize],
            r#""items""#
        );
    }

    #[test]
    fn test_invalid_template_literal() {
        let linter = create_linter();
        let result = linter.lint("provide(`theme`, theme)", 0);
        assert_eq!(result.warning_count, 1);
    }

    #[test]
    fn test_no_provide_inject() {
        let linter = create_linter();
        let result = linter.lint("const x = ref(0)", 0);
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_ignores_string_literal_source() {
        let linter = create_linter();
        let result = linter.lint(r#"const source = "provide('user', userData)""#, 0);
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_ignores_comment_source() {
        let linter = create_linter();
        let result = linter.lint("// inject('user')\nconst user = inject(UserKey)", 0);
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_ignores_member_named_provide() {
        let linter = create_linter();
        let result = linter.lint("container.provide('user', userData)", 0);
        assert_eq!(result.warning_count, 0);
    }
}
