//! script/require-function-return-type
//!
//! Require return type annotations on functions.
//!
//! Function definitions should declare their return type explicitly
//! to improve code readability and catch type errors early.
//! This applies to named functions, arrow functions assigned to const,
//! and methods in objects.
//!
//! ## Examples
//!
//! ### Invalid
//! ```ts
//! const add = (a: number, b: number) => {
//!   return a + b
//! }
//!
//! function greet(name: string) {
//!   return `Hello, ${name}`
//! }
//! ```
//!
//! ### Valid
//! ```ts
//! const add = (a: number, b: number): number => {
//!   return a + b
//! }
//!
//! function greet(name: string): string {
//!   return `Hello, ${name}`
//! }
//! ```
//!
//! ### Exceptions
//! - Function expressions in a typed expression position, including call/new
//!   arguments and their nested object properties
//! - Immediately invoked function expressions
//! - Arrow functions without parenthesized parameters (e.g., `x => x + 1`)

use crate::script_pass::{NodeRule, PassRule, ScriptPass, TypeSyntax, Walk};
use oxc_ast::{
    AstKind, AstType,
    ast::{ArrowFunctionExpression, Function, Program},
};
use oxc_span::{GetSpan, Span};
use vize_l0::cstr;

use super::{ScriptLintResult, ScriptRule, ScriptRuleMeta, SfcScriptContext};
use crate::diagnostic::{LintDiagnostic, Severity};

static META: ScriptRuleMeta = ScriptRuleMeta {
    name: "script/require-function-return-type",
    description: "Require return type annotations on functions",
    default_severity: Severity::Warning,
};

/// Require function return type annotations.
pub struct RequireFunctionReturnType;

impl ScriptRule for RequireFunctionReturnType {
    fn meta(&self) -> &'static ScriptRuleMeta {
        &META
    }

    fn uses_ast(&self) -> bool {
        true
    }

    fn check_program<'a>(
        &self,
        program: &'a Program<'a>,
        source: &str,
        offset: usize,
        result: &mut ScriptLintResult,
    ) {
        ScriptPass::check(
            ReturnTypeVisitor {
                source,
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
        source: &'a str,
        offset: usize,
        _sfc: SfcScriptContext<'a>,
    ) -> Option<PassRule<'a>> {
        Some(
            ReturnTypeVisitor {
                source,
                offset,
                result: ScriptLintResult::default(),
            }
            .into(),
        )
    }
}

pub(crate) struct ReturnTypeVisitor<'source> {
    source: &'source str,
    offset: usize,
    result: ScriptLintResult,
}

impl ReturnTypeVisitor<'_> {
    /// Keep this syntactic policy deliberately narrower than whole-program type
    /// inference. Call/new arguments are contextual expression positions, and
    /// that context propagates through object/array literals. Explicit type
    /// annotations and assertions provide the other local proof. A function
    /// boundary stops propagation so declarations inside a callback body still
    /// need their own return type.
    fn is_contextually_typed_or_iife(ancestors: &[AstKind<'_>], span: Span) -> bool {
        for ancestor in ancestors.iter().rev() {
            match ancestor {
                AstKind::Function(_) | AstKind::ArrowFunctionExpression(_) => return false,
                AstKind::ParenthesizedExpression(_)
                | AstKind::ObjectExpression(_)
                | AstKind::ArrayExpression(_) => {}
                AstKind::ObjectProperty(property) => {
                    if !property.value.span().contains_inclusive(span) {
                        return false;
                    }
                }
                AstKind::CallExpression(call) => {
                    return call.callee.span().contains_inclusive(span)
                        || call
                            .arguments
                            .iter()
                            .any(|argument| argument.span().contains_inclusive(span));
                }
                AstKind::NewExpression(expression) => {
                    return expression
                        .arguments
                        .iter()
                        .any(|argument| argument.span().contains_inclusive(span));
                }
                AstKind::VariableDeclarator(declaration) => {
                    return declaration.type_annotation.is_some()
                        && declaration
                            .init
                            .as_ref()
                            .is_some_and(|value| value.span().contains_inclusive(span));
                }
                AstKind::PropertyDefinition(definition) => {
                    return definition.type_annotation.is_some()
                        && definition
                            .value
                            .as_ref()
                            .is_some_and(|value| value.span().contains_inclusive(span));
                }
                AstKind::FormalParameter(parameter) => {
                    return parameter.type_annotation.is_some()
                        && parameter
                            .initializer
                            .as_ref()
                            .is_some_and(|value| value.span().contains_inclusive(span));
                }
                AstKind::TSAsExpression(expression) => {
                    return expression.expression.span().contains_inclusive(span);
                }
                AstKind::TSTypeAssertion(expression) => {
                    return expression.expression.span().contains_inclusive(span);
                }
                AstKind::TSSatisfiesExpression(expression) => {
                    return expression.expression.span().contains_inclusive(span);
                }
                _ => return false,
            }
        }
        false
    }
}

impl ReturnTypeVisitor<'_> {
    fn on_function(&mut self, function: &Function<'_>, ancestors: &[AstKind<'_>]) {
        if function.body.is_some()
            && function.return_type.is_none()
            && !(function.is_expression()
                && Self::is_contextually_typed_or_iife(ancestors, function.span))
        {
            // Keep the established function-keyword span and message. Method
            // signatures and ambient declarations are not runtime functions.
            let header = self
                .source
                .get(function.span.start as usize..function.params.span.start as usize)
                .unwrap_or_default();
            if let Some(keyword) = header.find("function ") {
                let name = header.get(keyword + 9..).unwrap_or_default().trim();
                let message = if name.is_empty() {
                    "Function is missing a return type annotation".into()
                } else {
                    cstr!("Function '{}' is missing a return type annotation", name)
                };
                self.result.add_diagnostic(
                    LintDiagnostic::warn(
                        META.name,
                        message,
                        self.offset as u32 + function.span.start + keyword as u32,
                        self.offset as u32 + function.params.span.end,
                    )
                    .with_help(
                        "Add a return type annotation: `function fn(...): ReturnType { ... }`",
                    ),
                );
            }
        }
    }

    fn on_arrow_function_expression(
        &mut self,
        arrow: &ArrowFunctionExpression<'_>,
        ancestors: &[AstKind<'_>],
    ) {
        let start = arrow.params.span.start as usize;
        let end = arrow.params.span.end as usize;
        let params = self.source.get(start..end).unwrap_or_default();
        // Retain the parenthesized-arrow policy while selecting genuine runtime
        // expressions, never TSFunctionType. Context is derived from AST
        // ownership instead of the byte immediately before the parameter list.
        if arrow.return_type.is_none()
            && params.starts_with('(')
            && !Self::is_contextually_typed_or_iife(ancestors, arrow.span)
        {
            let tail = self
                .source
                .get(end..arrow.body.span.start as usize)
                .unwrap_or_default();
            if let Some(operator) = tail.find("=>") {
                self.result.add_diagnostic(
                    LintDiagnostic::warn(
                        META.name,
                        "Arrow function is missing a return type annotation",
                        (self.offset + start) as u32,
                        (self.offset + end + operator + 2) as u32,
                    )
                    .with_help(
                        "Add a return type annotation: `const fn = (...): ReturnType => { ... }`",
                    ),
                );
            }
        }
    }
}

impl<'n> NodeRule<'n> for ReturnTypeVisitor<'_> {
    const ENTER: &'static [AstType] = &[AstType::Function, AstType::ArrowFunctionExpression];
    const TYPES: TypeSyntax = TypeSyntax::All;
    const ANCESTORS: bool = true;

    fn enter_in(
        &mut self,
        kind: AstKind<'n>,
        ancestors: &[AstKind<'n>],
        _result: &mut ScriptLintResult,
    ) -> Walk {
        match kind {
            AstKind::Function(function) => self.on_function(function, ancestors),
            AstKind::ArrowFunctionExpression(arrow) => {
                self.on_arrow_function_expression(arrow, ancestors);
            }
            _ => {}
        }
        Walk::Children
    }

    fn finish(&mut self, result: &mut ScriptLintResult) {
        result.extend(std::mem::take(&mut self.result));
    }
}

#[cfg(test)]
mod tests {
    use super::RequireFunctionReturnType;
    use crate::rules::script::ScriptLinter;

    fn create_linter() -> ScriptLinter {
        let mut linter = ScriptLinter::new();
        linter.add_rule(Box::new(RequireFunctionReturnType));
        linter
    }

    #[test]
    fn test_valid_function_with_return_type() {
        let linter = create_linter();
        let result = linter.lint(
            "function greet(name: string): string { return `Hello, ${name}` }",
            0,
        );
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_invalid_function_without_return_type() {
        let linter = create_linter();
        let result = linter.lint(
            "function greet(name: string) { return `Hello, ${name}` }",
            0,
        );
        assert_eq!(result.warning_count, 1);
        insta::assert_debug_snapshot!(result.diagnostics);
    }

    #[test]
    fn test_no_functions() {
        let linter = create_linter();
        let result = linter.lint("const x = 1\nconst y = 2", 0);
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_arrow_span_is_a_byte_offset_with_non_ascii_params() {
        let linter = create_linter();
        let source = "const 日=(v = '日') => v";
        let result = linter.lint(source, 0);
        assert_eq!(result.warning_count, 1);
        let open = source.find('(').unwrap() as u32;
        assert_eq!(result.diagnostics[0].start, open);
    }
}
