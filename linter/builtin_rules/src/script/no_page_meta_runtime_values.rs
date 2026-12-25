//! nuxt/no-page-meta-runtime-values
//!
//! `definePageMeta()` is extracted into an eager build-time chunk. Nuxt/Vue
//! context APIs, `this`, and `await` are therefore invalid at the macro's eager
//! level, but remain valid inside callbacks such as `middleware` and
//! `validate`. This ports `@nuxt/eslint-plugin` 1.16.0's syntax-only boundary
//! and direct-callee checks exactly.

use super::{ScriptLintResult, ScriptRule, ScriptRuleMeta};
use oxc_ast::ast::{
    ArrowFunctionExpression, AwaitExpression, CallExpression, Expression, Function, Program,
    ThisExpression,
};
use oxc_ast_visit::{
    Visit,
    walk::{
        walk_arrow_function_expression, walk_await_expression, walk_call_expression, walk_function,
    },
};
use oxc_span::Span;
use oxc_syntax::scope::ScopeFlags;
use vize_linter_rule::diagnostic::{LintDiagnostic, Severity};
use vize_shared_lib::cstr;

static META: ScriptRuleMeta = ScriptRuleMeta {
    name: "nuxt/no-page-meta-runtime-values",
    description: "Disallow runtime context values inside `definePageMeta` at the eager level, which is extracted into a separate chunk at build time and runs before component setup",
    default_severity: Severity::Error,
};

/// Disallow runtime-only values at the eager level of `definePageMeta()`.
pub struct NoPageMetaRuntimeValues;

impl ScriptRule for NoPageMetaRuntimeValues {
    fn meta(&self) -> &'static ScriptRuleMeta {
        &META
    }

    #[inline]
    fn uses_ast(&self) -> bool {
        true
    }

    fn check_program<'a>(
        &self,
        program: &'a Program<'a>,
        _source: &str,
        offset: usize,
        result: &mut ScriptLintResult,
    ) {
        let mut visitor = PageMetaVisitor {
            inside_define_page_meta: false,
            function_depth: 0,
            offset,
            result,
        };
        visitor.visit_program(program);
    }
}

struct PageMetaVisitor<'result> {
    inside_define_page_meta: bool,
    function_depth: u32,
    offset: usize,
    result: &'result mut ScriptLintResult,
}

impl<'a> Visit<'a> for PageMetaVisitor<'_> {
    fn visit_call_expression(&mut self, call: &CallExpression<'a>) {
        if !self.inside_define_page_meta && is_define_page_meta_call(call) {
            self.inside_define_page_meta = true;
            walk_call_expression(self, call);
            self.inside_define_page_meta = false;
            self.function_depth = 0;
            return;
        }

        if self.is_at_eager_level()
            && let Some(name) = identifier_callee_name(call)
            && is_runtime_context_api(name)
        {
            self.report_context_call(call.span, name);
        }
        walk_call_expression(self, call);
    }

    fn visit_arrow_function_expression(&mut self, arrow: &ArrowFunctionExpression<'a>) {
        if self.inside_define_page_meta {
            self.function_depth += 1;
            walk_arrow_function_expression(self, arrow);
            self.function_depth -= 1;
        } else {
            walk_arrow_function_expression(self, arrow);
        }
    }

    fn visit_function(&mut self, function: &Function<'a>, flags: ScopeFlags) {
        if self.inside_define_page_meta {
            self.function_depth += 1;
            walk_function(self, function, flags);
            self.function_depth -= 1;
        } else {
            walk_function(self, function, flags);
        }
    }

    fn visit_this_expression(&mut self, this: &ThisExpression) {
        if self.is_at_eager_level() {
            self.report(
                this.span,
                "`definePageMeta()` is extracted at build time and runs before component setup. `this` is not available in the extracted context.",
            );
        }
    }

    fn visit_await_expression(&mut self, await_expression: &AwaitExpression<'a>) {
        if self.is_at_eager_level() {
            self.report(
                await_expression.span,
                "`definePageMeta()` is extracted at build time. `await` is not supported inside `definePageMeta`.",
            );
        }
        walk_await_expression(self, await_expression);
    }
}

impl PageMetaVisitor<'_> {
    #[inline]
    fn is_at_eager_level(&self) -> bool {
        self.inside_define_page_meta && self.function_depth == 0
    }

    fn report_context_call(&mut self, span: Span, name: &str) {
        self.report(
            span,
            cstr!("`definePageMeta()` is extracted at build time and runs before component setup. `{name}()` requires a Nuxt/Vue runtime context that is not available here. Move it inside a `middleware` or `validate` function."),
        );
    }

    fn report(&mut self, span: Span, message: impl Into<vize_shared_lib::String>) {
        self.result.add_diagnostic(LintDiagnostic::error(
            META.name,
            message,
            self.offset as u32 + span.start,
            self.offset as u32 + span.end,
        ));
    }
}

fn is_define_page_meta_call(call: &CallExpression<'_>) -> bool {
    identifier_callee_name(call) == Some("definePageMeta")
}

fn identifier_callee_name<'call>(call: &'call CallExpression<'_>) -> Option<&'call str> {
    let Expression::Identifier(identifier) = &call.callee else {
        return None;
    };
    Some(identifier.name.as_str())
}

fn is_runtime_context_api(name: &str) -> bool {
    matches!(
        name,
        "ref"
            | "shallowRef"
            | "customRef"
            | "computed"
            | "reactive"
            | "shallowReactive"
            | "readonly"
            | "shallowReadonly"
            | "toRef"
            | "toRefs"
            | "watch"
            | "watchEffect"
            | "watchPostEffect"
            | "watchSyncEffect"
            | "effectScope"
            | "onScopeDispose"
            | "onBeforeMount"
            | "onMounted"
            | "onBeforeUpdate"
            | "onUpdated"
            | "onBeforeUnmount"
            | "onUnmounted"
            | "onActivated"
            | "onDeactivated"
            | "onErrorCaptured"
            | "onRenderTracked"
            | "onRenderTriggered"
            | "onServerPrefetch"
            | "inject"
            | "getCurrentInstance"
    ) || name.starts_with("use") && name.as_bytes().get(3).is_some_and(u8::is_ascii_uppercase)
}

#[cfg(test)]
#[expect(clippy::string_slice, reason = "tests assert by panicking")]
mod tests {
    use super::{META, NoPageMetaRuntimeValues};
    use crate::script::{ScriptLintResult, ScriptLinter, ScriptRule};
    use serde_json::Value;
    use vize_linter_rule::diagnostic::Severity;

    const CORPUS: &str = include_str!(
        "../../../adapters/nuxt-lint-config/test/nuxt-eslint-compat/fixtures/corpus.json"
    );
    const RECORDING: &str = include_str!(
        "../../../adapters/nuxt-lint-config/test/nuxt-eslint-compat/fixtures/nuxt-eslint-output.json"
    );

    fn lint(source: &str) -> ScriptLintResult {
        let mut linter = ScriptLinter::new();
        linter.add_rule(Box::new(NoPageMetaRuntimeValues));
        linter.lint(source, 0)
    }

    fn line_column(source: &str, offset: usize) -> (u64, u64) {
        let prefix = &source[..offset];
        let line = prefix.bytes().filter(|byte| *byte == b'\n').count() as u64 + 1;
        let column = prefix
            .rsplit_once('\n')
            .map_or(prefix, |(_, tail)| tail)
            .len() as u64
            + 1;
        (line, column)
    }

    #[test]
    fn metadata_matches_the_nuxt_rule_contract() {
        let meta = NoPageMetaRuntimeValues.meta();
        assert_eq!(meta.name, "nuxt/no-page-meta-runtime-values");
        assert_eq!(
            meta.description,
            "Disallow runtime context values inside `definePageMeta` at the eager level, which is extracted into a separate chunk at build time and runs before component setup"
        );
        assert_eq!(meta.default_severity, Severity::Error);

        let registered = vize_linter::builtin_script_rules()
            .into_iter()
            .find(|entry| entry.name == meta.name)
            .unwrap();
        assert_eq!(registered.category, "Nuxt");
        assert!(!registered.fixable);
        assert_eq!(registered.presets, &["nuxt"]);
    }

    #[test]
    fn exact_diagnostic_is_non_fixable() {
        let source = "definePageMeta({ title: useRoute() })";
        let result = lint(source);
        assert_eq!(result.error_count, 1);
        assert_eq!(result.warning_count, 0);

        let diagnostic = &result.diagnostics[0];
        let start = source.find("useRoute").unwrap() as u32;
        let end = start + "useRoute()".len() as u32;
        assert_eq!(diagnostic.rule_name, META.name);
        assert_eq!(diagnostic.severity, Severity::Error);
        assert_eq!(
            diagnostic.message,
            "`definePageMeta()` is extracted at build time and runs before component setup. `useRoute()` requires a Nuxt/Vue runtime context that is not available here. Move it inside a `middleware` or `validate` function."
        );
        assert_eq!((diagnostic.start, diagnostic.end), (start, end));
        assert!(diagnostic.fix.is_none());
    }

    #[test]
    fn diagnostic_offsets_include_the_sfc_block_offset() {
        let source = "definePageMeta({ owner: this })";
        let mut result = ScriptLintResult::default();
        NoPageMetaRuntimeValues.check(source, 41, &mut result);
        let local_start = source.find("this").unwrap() as u32;
        let diagnostic = &result.diagnostics[0];
        assert_eq!(
            (diagnostic.start, diagnostic.end),
            (41 + local_start, 41 + local_start + 4)
        );
        assert!(diagnostic.fix.is_none());
    }

    #[test]
    fn matches_the_recorded_nuxt_eslint_plugin_oracle() {
        let corpus: Value = serde_json::from_str(CORPUS).unwrap();
        let recording: Value = serde_json::from_str(RECORDING).unwrap();
        let cases = corpus["noPageMetaRuntimeValuesCases"].as_array().unwrap();
        let recorded = recording["noPageMetaRuntimeValuesCases"]
            .as_object()
            .unwrap();

        for case in cases {
            let id = case["id"].as_str().unwrap();
            let source = case["source"].as_str().unwrap();
            let upstream = &recorded[id];
            let expected_messages = upstream["messages"].as_array().unwrap();
            let result = lint(source);

            assert_eq!(
                result.diagnostics.len(),
                expected_messages.len(),
                "diagnostic count for {id}"
            );
            for (diagnostic, expected) in result.diagnostics.iter().zip(expected_messages) {
                assert_eq!(
                    diagnostic.rule_name,
                    expected["ruleId"].as_str().unwrap(),
                    "{id}"
                );
                assert_eq!(diagnostic.severity, Severity::Error, "{id}");
                assert_eq!(
                    diagnostic.message,
                    expected["message"].as_str().unwrap(),
                    "{id}"
                );
                assert!(diagnostic.fix.is_none(), "{id}");
                assert!(expected["fix"].is_null(), "upstream fixability for {id}");

                let start = expected["range"][0].as_u64().unwrap();
                let end = expected["range"][1].as_u64().unwrap();
                assert_eq!(
                    (u64::from(diagnostic.start), u64::from(diagnostic.end)),
                    (start, end),
                    "diagnostic range for {id}"
                );
                assert_eq!(
                    line_column(source, start as usize),
                    (
                        expected["line"].as_u64().unwrap(),
                        expected["column"].as_u64().unwrap()
                    ),
                    "diagnostic start location for {id}"
                );
                assert_eq!(
                    line_column(source, end as usize),
                    (
                        expected["endLine"].as_u64().unwrap(),
                        expected["endColumn"].as_u64().unwrap()
                    ),
                    "diagnostic end location for {id}"
                );
            }

            assert_eq!(upstream["fixed"].as_bool(), Some(false), "{id}");
            assert_eq!(upstream["output"].as_str(), Some(source), "{id}");
            assert_eq!(upstream["secondPassFixed"].as_bool(), Some(false), "{id}");
            assert_eq!(upstream["secondPassOutput"].as_str(), Some(source), "{id}");
            assert_eq!(
                upstream["secondPassMessageCount"].as_u64(),
                Some(expected_messages.len() as u64),
                "second pass diagnostic count for {id}"
            );
            assert_eq!(
                upstream["secondPassMessagesMatch"].as_bool(),
                Some(true),
                "second pass diagnostics for {id}"
            );

            let second_pass = lint(source);
            assert_eq!(
                second_pass.diagnostics.len(),
                result.diagnostics.len(),
                "Rust second pass for {id}"
            );
        }
    }

    #[test]
    fn uses_utf8_byte_offsets() {
        let source = "definePageMeta({ title: 'é', route: useRoute() })";
        let result = lint(source);
        let start = source.find("useRoute").unwrap() as u32;
        assert_eq!(result.diagnostics[0].start, start);
        assert_eq!(result.diagnostics[0].end, start + "useRoute()".len() as u32);
    }
}
