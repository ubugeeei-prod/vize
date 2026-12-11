//! script/no-unstable-nested-components
//!
//! Disallow component definition calls inside Options API `setup` and `render`.
//! A component definition created there gets a fresh identity for each setup or
//! render execution; define child components at module scope instead.

use super::{ScriptLintResult, ScriptRule, ScriptRuleMeta, SfcScriptContext};
use crate::diagnostic::{LintDiagnostic, Severity};
use crate::script_pass::{NodeRule, PassRule, Root, ScriptPass, TypeSyntax, Walk};
use oxc_ast::ast::{
    CallExpression, Expression, FunctionBody, ObjectProperty, Program, PropertyKey,
};
use oxc_ast::{AstKind, AstType};
use oxc_span::{GetSpan, Span};
use vize_croquis::script_parser::collect_options_descriptor;

static META: ScriptRuleMeta = ScriptRuleMeta {
    name: "script/no-unstable-nested-components",
    description: "Disallow component definitions inside setup or render functions",
    default_severity: Severity::Warning,
};

/// Implements the `script/no-unstable-nested-components` lint rule.
pub struct NoUnstableNestedComponents;

impl ScriptRule for NoUnstableNestedComponents {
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
        if let Some(rule) = pass_state(program, offset) {
            ScriptPass::check(rule, program, result);
        }
    }

    fn pass_rule<'a>(
        &'a self,
        program: &'a Program<'a>,
        _source: &'a str,
        offset: usize,
        _sfc: SfcScriptContext<'a>,
    ) -> Option<PassRule<'a>> {
        pass_state(program, offset).map(Into::into)
    }
}

fn pass_state(program: &Program<'_>, offset: usize) -> Option<OptionsMethodVisitor> {
    let descriptor = collect_options_descriptor(program)?;
    let target_keys: Vec<(u32, u32)> = descriptor
        .option_keys
        .iter()
        .filter(|key| matches!(key.name.as_str(), "setup" | "render"))
        .map(|key| (key.start, key.end))
        .collect();
    (!target_keys.is_empty()).then(|| OptionsMethodVisitor {
        target_keys,
        offset,
        result: ScriptLintResult::default(),
    })
}

pub(crate) struct OptionsMethodVisitor {
    target_keys: Vec<(u32, u32)>,
    offset: usize,
    result: ScriptLintResult,
}

impl<'a> OptionsMethodVisitor {
    fn on_object_property(&mut self, it: &ObjectProperty<'a>) {
        if key_matches(it, &self.target_keys)
            && let Some(body) = property_function_body(it)
            && let Some((_, nested)) = ScriptPass::walk(
                NestedComponentVisitor {
                    offset: self.offset,
                    result: ScriptLintResult::default(),
                },
                Root::FunctionBody(body),
            )
        {
            self.result.extend(nested);
        }
    }
}

impl<'a> NodeRule<'a> for OptionsMethodVisitor {
    const ENTER: &'static [AstType] = &[AstType::ObjectProperty];
    const TYPES: TypeSyntax = TypeSyntax::RuntimeOnly;

    fn enter(
        &mut self,
        kind: AstKind<'a>,
        _result: &mut crate::rules::script::ScriptLintResult,
    ) -> Walk {
        if let AstKind::ObjectProperty(it) = kind {
            self.on_object_property(it);
        }
        Walk::Children
    }

    fn finish(&mut self, result: &mut ScriptLintResult) {
        result.extend(std::mem::take(&mut self.result));
    }
}

pub(crate) struct NestedComponentVisitor {
    offset: usize,
    result: ScriptLintResult,
}

impl<'a> NestedComponentVisitor {
    fn on_call_expression(&mut self, it: &CallExpression<'a>) {
        if is_component_definition_callee(&it.callee) {
            self.report(it.span);
        }
    }
}

impl<'a> NodeRule<'a> for NestedComponentVisitor {
    const ENTER: &'static [AstType] = &[AstType::CallExpression];
    const TYPES: TypeSyntax = TypeSyntax::RuntimeOnly;

    fn enter(
        &mut self,
        kind: AstKind<'a>,
        _result: &mut crate::rules::script::ScriptLintResult,
    ) -> Walk {
        if let AstKind::CallExpression(it) = kind {
            self.on_call_expression(it);
        }
        Walk::Children
    }

    fn finish(&mut self, result: &mut ScriptLintResult) {
        result.extend(std::mem::take(&mut self.result));
    }
}

impl NestedComponentVisitor {
    fn report(&mut self, span: Span) {
        let start = self.offset as u32 + span.start;
        let end = self.offset as u32 + span.end;
        self.result.add_diagnostic(
            LintDiagnostic::warn(
                META.name,
                "Do not define a component inside setup or render.",
                start,
                end,
            )
            .with_label("nested component definition", start, end)
            .with_help(
                "Move the component definition to module scope so the child component keeps a \
                 stable identity across setup/render executions.",
            ),
        );
    }
}

fn key_matches(property: &ObjectProperty<'_>, targets: &[(u32, u32)]) -> bool {
    if property.computed || !matches!(property_key_name(&property.key), Some("setup" | "render")) {
        return false;
    }
    let span = property.key.span();
    targets
        .iter()
        .any(|(start, end)| span.start == *start && span.end == *end)
}

fn property_function_body<'a>(property: &'a ObjectProperty<'a>) -> Option<&'a FunctionBody<'a>> {
    match &property.value {
        Expression::FunctionExpression(function) => function.body.as_deref(),
        Expression::ArrowFunctionExpression(arrow) => Some(&arrow.body),
        _ => None,
    }
}

fn is_component_definition_callee(expression: &Expression<'_>) -> bool {
    match expression {
        Expression::Identifier(identifier) => {
            matches!(
                identifier.name.as_str(),
                "defineComponent" | "defineAsyncComponent"
            )
        }
        Expression::StaticMemberExpression(member) => {
            matches!(
                member.property.name.as_str(),
                "defineComponent" | "defineAsyncComponent"
            )
        }
        Expression::ParenthesizedExpression(paren) => {
            is_component_definition_callee(&paren.expression)
        }
        Expression::TSAsExpression(ts_as) => is_component_definition_callee(&ts_as.expression),
        Expression::TSSatisfiesExpression(ts) => is_component_definition_callee(&ts.expression),
        Expression::TSNonNullExpression(ts) => is_component_definition_callee(&ts.expression),
        _ => false,
    }
}

fn property_key_name<'a>(key: &'a PropertyKey<'a>) -> Option<&'a str> {
    match key {
        PropertyKey::StaticIdentifier(id) => Some(id.name.as_str()),
        PropertyKey::StringLiteral(string) => Some(string.value.as_str()),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::NoUnstableNestedComponents;
    use crate::rules::script::ScriptLinter;

    fn lint(source: &str) -> crate::rules::script::ScriptLintResult {
        let mut linter = ScriptLinter::new();
        linter.add_rule(Box::new(NoUnstableNestedComponents));
        linter.lint(source, 0)
    }

    #[test]
    fn reports_define_component_inside_setup() {
        let result = lint(
            r#"
export default {
  setup() {
    const Child = defineComponent({ name: 'Child' })
    return { Child }
  }
}
"#,
        );
        assert_eq!(result.warning_count, 1);
        insta::assert_debug_snapshot!(result.diagnostics);
    }

    #[test]
    fn reports_member_define_component_inside_render() {
        let result = lint(
            r#"
export default {
  render() {
    const Child = Vue.defineComponent({ name: 'Child' })
    return h(Child)
  }
}
"#,
        );
        assert_eq!(result.warning_count, 1);
    }

    #[test]
    fn reports_arrow_expression_body_inside_setup() {
        let result = lint(
            r#"
export default {
  setup: () => defineComponent({ name: 'Child' })
}
"#,
        );
        assert_eq!(result.warning_count, 1);
    }

    #[test]
    fn reports_define_async_component_inside_setup() {
        let result = lint(
            r#"
export default {
  setup() {
    const Child = defineAsyncComponent(() => import('./Child.vue'))
    return { Child }
  }
}
"#,
        );
        assert_eq!(result.warning_count, 1);
    }

    #[test]
    fn allows_module_scope_child_component() {
        let result = lint(
            r#"
const Child = defineComponent({ name: 'Child' })
export default {
  setup() {
    return { Child }
  }
}
"#,
        );
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn allows_factory_outside_component_execution() {
        let result = lint(
            r#"
function makeChild() {
  return defineComponent({ name: 'Child' })
}
export default {
  setup() {
    return {}
  }
}
"#,
        );
        assert_eq!(result.warning_count, 0);
    }
}
