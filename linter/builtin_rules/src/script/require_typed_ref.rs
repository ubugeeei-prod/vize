//! script/require-typed-ref
//!
//! Require an explicit type argument on a `ref()` or `shallowRef()` whose initial value cannot be
//! inferred.
//!
//! When `ref()` is called with no argument, or with `null` / `undefined`, the
//! inferred type collapses to `Ref<undefined>` / `Ref<null>` (or, in loose
//! configs, `Ref<any>`), which silently defeats type-checking on every later
//! read and write. Such a ref should carry an explicit type argument
//! (`ref<string>()`, `ref<User | null>(null)`) so the intended element type is
//! known up front. A direct identifier binding annotation also supplies that
//! explicit type, for example `const value: Ref<string | null> = ref(null)`.
//!
//! Only the un-inferable initializers are flagged — empty, `null`, and
//! `undefined` calls *without* a type argument. An inferable literal or any
//! explicitly typed call is left alone. The helper must be imported from `vue`
//! directly or under an alias.
//!
//! Mirrors [`vue/require-typed-ref`](https://eslint.vuejs.org/rules/require-typed-ref.html),
//! which applies to TypeScript only.
//!
//! ## Examples
//!
//! ### Invalid
//! ```ts
//! import { ref } from 'vue'
//!
//! const a = ref()           // Ref<undefined>
//! const b = ref(null)       // Ref<null>
//! const c = ref(undefined)  // Ref<undefined>
//! ```
//!
//! ### Valid
//! ```ts
//! import { ref } from 'vue'
//!
//! const a = ref<string>()
//! const b = ref<User | null>(null)
//! const c = ref(0)          // inferred Ref<number>
//! ```

use super::{ScriptLintResult, ScriptRule, ScriptRuleMeta, SfcScriptContext};
use oxc_ast::ast::{
    BindingPattern, CallExpression, Expression, ImportDeclaration, ImportDeclarationSpecifier,
    Program, VariableDeclarator,
};
use oxc_ast_visit::{
    Visit,
    walk::{walk_call_expression, walk_import_declaration, walk_variable_declarator},
};
use oxc_span::Span;
use vize_linter_rule::diagnostic::{LintDiagnostic, Severity};
use vize_shared_lib::{CompactString, FxHashSet};

static META: ScriptRuleMeta = ScriptRuleMeta {
    name: "script/require-typed-ref",
    description: "Require an explicit type argument on a ref() initialized with no value, null, or undefined",
    default_severity: Severity::Warning,
};

const MESSAGE: &str = "This ref() should have an explicit type argument.";
const HELP: &str = "A ref() initialized with no value, `null`, or `undefined` infers `Ref<undefined>`/`Ref<null>`, \
     which disables type-checking. Add a type argument, e.g. `ref<string>()`.";

/// Require an explicit type argument on un-inferable `ref()` calls.
pub struct RequireTypedRef;

impl ScriptRule for RequireTypedRef {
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
        check_program_with_aliases(program, offset, FxHashSet::default(), result);
    }

    fn check_program_with_sfc<'a>(
        &self,
        program: &'a Program<'a>,
        source: &str,
        offset: usize,
        sfc: SfcScriptContext<'_>,
        result: &mut ScriptLintResult,
    ) {
        if !sfc.typescript_jsx {
            let aliases = sfc
                .sibling_program
                .map(collect_ref_aliases)
                .unwrap_or_default();
            let _ = source;
            check_program_with_aliases(program, offset, aliases, result);
        }
    }
}

fn check_program_with_aliases<'a>(
    program: &'a Program<'a>,
    offset: usize,
    ref_aliases: FxHashSet<CompactString>,
    result: &mut ScriptLintResult,
) {
    let mut visitor = RequireTypedRefVisitor {
        offset,
        result,
        ref_aliases,
        annotated_initializer: None,
    };
    visitor.visit_program(program);
}

fn collect_ref_aliases(program: &Program<'_>) -> FxHashSet<CompactString> {
    let mut aliases = FxHashSet::default();
    for statement in &program.body {
        let oxc_ast::ast::Statement::ImportDeclaration(import) = statement else {
            continue;
        };
        if import.source.value.as_str() != "vue" {
            continue;
        }
        for specifier in import.specifiers.iter().flatten() {
            let ImportDeclarationSpecifier::ImportSpecifier(specifier) = specifier else {
                continue;
            };
            if matches!(specifier.imported.name().as_str(), "ref" | "shallowRef") {
                aliases.insert(CompactString::new(specifier.local.name.as_str()));
            }
        }
    }
    aliases
}

struct RequireTypedRefVisitor<'result> {
    offset: usize,
    result: &'result mut ScriptLintResult,
    /// Local names bound to `ref` / `shallowRef` imports from `vue`.
    ref_aliases: FxHashSet<CompactString>,
    /// A binding annotation only types a syntactically direct ref call.
    /// An intervening assertion (`ref() as Ref<T>`) is not the same contract.
    annotated_initializer: Option<Span>,
}

impl<'a> Visit<'a> for RequireTypedRefVisitor<'_> {
    skip_type_syntax!('a);

    fn visit_import_declaration(&mut self, it: &ImportDeclaration<'a>) {
        if it.source.value.as_str() == "vue"
            && let Some(specifiers) = &it.specifiers
        {
            for specifier in specifiers {
                let ImportDeclarationSpecifier::ImportSpecifier(specifier) = specifier else {
                    continue;
                };
                if matches!(specifier.imported.name().as_str(), "ref" | "shallowRef") {
                    self.ref_aliases
                        .insert(CompactString::new(specifier.local.name.as_str()));
                }
            }
        }
        walk_import_declaration(self, it);
    }

    fn visit_variable_declarator(&mut self, it: &VariableDeclarator<'a>) {
        let previous = self.annotated_initializer;
        self.annotated_initializer = if it.type_annotation.is_some()
            && matches!(&it.id, BindingPattern::BindingIdentifier(_))
        {
            it.init.as_ref().and_then(direct_call_span)
        } else {
            None
        };
        walk_variable_declarator(self, it);
        self.annotated_initializer = previous;
    }

    fn visit_call_expression(&mut self, it: &CallExpression<'a>) {
        if self.is_ref_call(it)
            && it.type_arguments.is_none()
            && init_is_uninferable(it)
            && self.annotated_initializer != Some(it.span)
        {
            let start = self.offset as u32 + it.span.start;
            let end = self.offset as u32 + it.span.end;
            self.result.add_diagnostic(
                LintDiagnostic::warn(META.name, MESSAGE, start, end)
                    .with_label("missing type argument", start, end)
                    .with_help(HELP),
            );
        }
        walk_call_expression(self, it);
    }
}

fn direct_call_span(expression: &Expression<'_>) -> Option<Span> {
    match expression {
        Expression::CallExpression(call) => Some(call.span),
        Expression::ParenthesizedExpression(parenthesized) => {
            direct_call_span(&parenthesized.expression)
        }
        _ => None,
    }
}

impl RequireTypedRefVisitor<'_> {
    /// Whether the callee is the `ref` helper imported from `vue`. Requires the
    /// import to be present so a local `ref` in a non-vue file is not flagged.
    fn is_ref_call(&self, call: &CallExpression<'_>) -> bool {
        matches!(
            &call.callee,
            Expression::Identifier(identifier) if self.ref_aliases.contains(identifier.name.as_str())
        )
    }
}

/// Whether the call's initializer is un-inferable: no argument, or a single
/// `null` / `undefined` argument.
fn init_is_uninferable(call: &CallExpression<'_>) -> bool {
    match call.arguments.first() {
        None => true,
        Some(first) if call.arguments.len() == 1 => match first.as_expression() {
            Some(expression) => is_null_or_undefined(expression),
            None => false,
        },
        _ => false,
    }
}

/// Whether an expression is the literal `null` or the `undefined` identifier.
fn is_null_or_undefined(expression: &Expression<'_>) -> bool {
    match expression {
        Expression::NullLiteral(_) => true,
        Expression::Identifier(identifier) => identifier.name.as_str() == "undefined",
        Expression::ParenthesizedExpression(paren) => is_null_or_undefined(&paren.expression),
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::RequireTypedRef;
    use crate::script::ScriptLinter;
    use vize_linter::Linter;

    fn create_linter() -> ScriptLinter {
        let mut linter = ScriptLinter::new();
        linter.add_rule(Box::new(RequireTypedRef));
        linter
    }

    const IMPORT: &str = "import { ref } from 'vue'\n";

    #[test]
    fn test_valid_typed_empty() {
        let result = create_linter().lint(&format!("{IMPORT}const a = ref<string>()"), 0);
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_valid_typed_null() {
        let result = create_linter().lint(&format!("{IMPORT}const a = ref<User | null>(null)"), 0);
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_valid_inferable_literal() {
        let result = create_linter().lint(&format!("{IMPORT}const a = ref(0)"), 0);
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_valid_inferable_object() {
        let result = create_linter().lint(&format!("{IMPORT}const a = ref({{ count: 0 }})"), 0);
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_valid_ref_not_imported_from_vue() {
        // `ref` is not imported from vue, so this is some other function.
        let result = create_linter().lint("const a = ref()", 0);
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_invalid_untyped_shallow_ref() {
        let source = "import { shallowRef } from 'vue'\nconst value = shallowRef()";
        let result = create_linter().lint(source, 0);
        assert_eq!(result.warning_count, 1);
    }

    #[test]
    fn test_invalid_aliased_shallow_ref() {
        let source = "import { shallowRef as shallow } from 'vue'\nconst value = shallow(null)";
        let result = create_linter().lint(source, 0);
        assert_eq!(result.warning_count, 1);
    }

    #[test]
    fn test_invalid_bare_ref() {
        let result = create_linter().lint(&format!("{IMPORT}const a = ref()"), 0);
        assert_eq!(result.warning_count, 1);
        insta::assert_debug_snapshot!(result.diagnostics);
    }

    #[test]
    fn test_invalid_ref_null() {
        let result = create_linter().lint(&format!("{IMPORT}const a = ref(null)"), 0);
        assert_eq!(result.warning_count, 1);
    }

    #[test]
    fn test_invalid_ref_undefined() {
        let result = create_linter().lint(&format!("{IMPORT}const a = ref(undefined)"), 0);
        assert_eq!(result.warning_count, 1);
    }

    #[test]
    fn test_invalid_aliased_ref() {
        let result = create_linter().lint("import { ref as r } from 'vue'\nconst a = r()", 0);
        assert_eq!(result.warning_count, 1);
    }

    #[test]
    fn test_valid_typed_undefined() {
        let result = create_linter().lint(&format!("{IMPORT}const a = ref<string>(undefined)"), 0);
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_offset_applied() {
        let source = format!("{IMPORT}const a = ref()");
        let result = create_linter().lint(&source, 100);
        assert_eq!(result.warning_count, 1);
        let call_start = source.find("ref()").unwrap() as u32 + 100;
        assert_eq!(result.diagnostics[0].start, call_start);
    }

    #[test]
    fn test_vue_tsx_block_matches_upstream_exclusion() {
        let result = Linter::new()
            .with_enabled_rules(Some(vec!["script/require-typed-ref".into()]))
            .lint_sfc(
                "<script setup lang=\"tsx\">import { ref } from 'vue'; const input = ref()</script>",
                "Probe.vue",
            );
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn setup_uses_ref_imported_by_sibling_script() {
        let result = Linter::new()
            .with_enabled_rules(Some(vec!["script/require-typed-ref".into()]))
            .lint_sfc(
                r#"<script lang="ts">import { ref } from 'vue'</script>
<script setup lang="ts">const value = ref()</script>"#,
                "Probe.vue",
            );
        assert_eq!(result.warning_count, 1, "{:?}", result.diagnostics);
    }
}

#[cfg(test)]
mod ownership_tests;
