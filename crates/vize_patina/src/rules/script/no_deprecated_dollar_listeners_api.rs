//! script/no-deprecated-dollar-listeners-api
//!
//! Disallow the `$listeners` instance property.
//!
//! ## Rationale
//!
//! `$listeners` was removed in Vue 3. In Vue 2 it exposed the parent-scope
//! event listeners separately from `$attrs`; in Vue 3 listeners are plain
//! props prefixed with `on`, so they are merged into `$attrs`. Any code that
//! still reads the instance property (or the unbound template `$listeners`)
//! must migrate it to `$attrs` for Vue 3.
//!
//! Built-in Vue 3 presets enable this migration rule; Vue 2 presets leave it off.
//!
//! Template reads use original syntax, authored ranges and proven lexical scopes.
//! Proven setup values are separate; refusal proves nothing. Script coverage is unchanged.
//!
//! ## Examples
//!
//! ### Invalid
//! ```vue
//! <script>
//! export default {
//!   mounted() {
//!     const vm = this
//!     return vm.$listeners
//!   }
//! }
//! </script>
//! <template><Child v-on="$listeners" /></template>
//! ```
//!
//! ### Valid
//! ```vue
//! <script>
//! export default {
//!   mounted() {
//!     return this.$attrs
//!   }
//! }
//! </script>
//! <template><Child v-bind="$attrs" /></template>
//! ```

use super::{ScriptLintResult, ScriptRule, ScriptRuleMeta, ScriptTemplateRule, SfcScriptContext};
use crate::diagnostic::{LintDiagnostic, Severity};
use crate::script_pass::{NodeRule, PassRule, ScriptPass, TypeSyntax, Walk};
use oxc_ast::ast::{IdentifierReference, Program, StaticMemberExpression};
use oxc_ast::{AstKind, AstType};
use oxc_span::Span;

static META: ScriptRuleMeta = ScriptRuleMeta {
    name: "script/no-deprecated-dollar-listeners-api",
    description: "Disallow the $listeners instance property removed in Vue 3 (merged into $attrs)",
    default_severity: Severity::Error,
};

/// The deprecated instance property name removed in Vue 3.
const DOLLAR_LISTENERS: &str = "$listeners";

const MESSAGE: &str = "$listeners was removed in Vue 3 and merged into $attrs";
const HELP: &str = "Replace $listeners with $attrs. In Vue 3 listeners are passed as on-prefixed props and are \
     exposed through $attrs (or useAttrs() in the Composition API).";

/// Disallow the `$listeners` instance property (Vue 3 migration).
pub struct NoDeprecatedDollarListenersApi;

impl ScriptRule for NoDeprecatedDollarListenersApi {
    fn meta(&self) -> &'static ScriptRuleMeta {
        &META
    }

    #[inline]
    fn uses_ast(&self) -> bool {
        true
    }

    fn template_check(&self) -> Option<&dyn ScriptTemplateRule> {
        Some(self)
    }

    #[inline]
    fn check_program<'a>(
        &self,
        program: &'a Program<'a>,
        source: &str,
        offset: usize,
        result: &mut ScriptLintResult,
    ) {
        if !(source.contains("$listeners") || source.contains('\\')) {
            return;
        }
        ScriptPass::check(
            NoDeprecatedDollarListenersApiVisitor {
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
            NoDeprecatedDollarListenersApiVisitor {
                offset,
                result: ScriptLintResult::default(),
            }
            .into(),
        )
    }
}

pub(crate) struct NoDeprecatedDollarListenersApiVisitor {
    offset: usize,
    result: ScriptLintResult,
}

impl<'a> NoDeprecatedDollarListenersApiVisitor {
    fn on_static_member_expression(&mut self, it: &StaticMemberExpression<'a>) {
        if it.property.name.as_str() == DOLLAR_LISTENERS {
            self.push_diagnostic(it.property.span);
        }
    }

    fn on_identifier_reference(&mut self, it: &IdentifierReference<'a>) {
        // Preserve existing script warning coverage, including unknown receivers
        // and bare references. Template references have separate lexical scopes.
        if it.name.as_str() == DOLLAR_LISTENERS {
            self.push_diagnostic(it.span);
        }
    }
}

impl<'a> NodeRule<'a> for NoDeprecatedDollarListenersApiVisitor {
    const ENTER: &'static [AstType] = &[
        AstType::StaticMemberExpression,
        AstType::IdentifierReference,
    ];
    const TYPES: TypeSyntax = TypeSyntax::All;

    fn enter(&mut self, kind: AstKind<'a>, _result: &mut ScriptLintResult) -> Walk {
        match kind {
            AstKind::StaticMemberExpression(it) => self.on_static_member_expression(it),
            AstKind::IdentifierReference(it) => self.on_identifier_reference(it),
            _ => {}
        }
        Walk::Children
    }

    fn finish(&mut self, result: &mut ScriptLintResult) {
        result.extend(std::mem::take(&mut self.result));
    }
}

impl NoDeprecatedDollarListenersApiVisitor {
    fn push_diagnostic(&mut self, span: Span) {
        let start = self.offset as u32 + span.start;
        let end = self.offset as u32 + span.end;
        self.result
            .add_diagnostic(LintDiagnostic::error(META.name, MESSAGE, start, end).with_help(HELP));
    }
}

impl ScriptTemplateRule for NoDeprecatedDollarListenersApi {
    fn check_template(
        &self,
        references: &vize_croquis::drawer::TemplateReferences,
        component_bindings: &super::TemplateComponentBindings,
        offset: u32,
        result: &mut ScriptLintResult,
    ) {
        for reference in references.references() {
            if reference.name != DOLLAR_LISTENERS
                || reference.owner != vize_croquis::drawer::TemplateReferenceOwner::ComponentContext
                || !component_bindings.can_report_component_reference(DOLLAR_LISTENERS)
            {
                continue;
            }
            let span = reference.span;
            result.add_diagnostic(
                LintDiagnostic::error(META.name, MESSAGE, offset + span.start, offset + span.end)
                    .with_help(HELP),
            );
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{META, NoDeprecatedDollarListenersApi};
    use crate::linter::Linter;
    use crate::rules::script::ScriptLinter;

    fn create_linter() -> ScriptLinter {
        let mut linter = ScriptLinter::new();
        linter.add_rule(Box::new(NoDeprecatedDollarListenersApi));
        linter
    }

    #[test]
    fn test_valid_uses_attrs() {
        let linter = create_linter();
        let result = linter.lint("const handlers = this.$attrs", 0);
        assert_eq!(result.error_count, 0);
    }

    #[test]
    fn test_valid_no_dollar_listeners() {
        let linter = create_linter();
        let result = linter.lint(
            r#"
import { useAttrs } from 'vue'
const attrs = useAttrs()
const onClick = attrs.onClick
"#,
            0,
        );
        assert_eq!(result.error_count, 0);
    }

    #[test]
    fn test_valid_similar_named_property_not_flagged() {
        // `$listenersCount` / `listeners` must not be confused with `$listeners`.
        let linter = create_linter();
        let result = linter.lint(
            "const a = this.$listenersCount; const b = ctx.listeners; const c = $listener",
            0,
        );
        assert_eq!(result.error_count, 0);
    }

    #[test]
    fn test_valid_dollar_attrs_and_emit_not_flagged() {
        // Sibling instance APIs that DO exist in Vue 3 must not be reported.
        let linter = create_linter();
        let result = linter.lint("this.$attrs; this.$emit('input'); this.$slots", 0);
        assert_eq!(result.error_count, 0);
    }

    #[test]
    fn test_invalid_this_dollar_listeners() {
        let linter = create_linter();
        let result = linter.lint("const handlers = this.$listeners", 0);
        assert_eq!(result.error_count, 1);
    }

    #[test]
    fn test_invalid_ctx_dollar_listeners() {
        let linter = create_linter();
        let result = linter.lint(
            "export default { setup(_, ctx) { return ctx.$listeners } }",
            0,
        );
        assert_eq!(result.error_count, 1);
    }

    #[test]
    fn test_invalid_vm_dollar_listeners() {
        let linter = create_linter();
        let result = linter.lint("const forwarded = vm.$listeners", 0);
        assert_eq!(result.error_count, 1);
    }

    #[test]
    fn test_invalid_bare_dollar_listeners_reference() {
        let linter = create_linter();
        let result = linter.lint("emit('listeners', $listeners)", 0);
        assert_eq!(result.error_count, 1);
    }

    #[test]
    fn test_invalid_multiple_dollar_listeners() {
        let linter = create_linter();
        let result = linter.lint(
            r#"
const a = this.$listeners
const b = ctx.$listeners
"#,
            0,
        );
        assert_eq!(result.error_count, 2);
    }

    #[test]
    fn test_member_access_not_double_counted() {
        // `this.$listeners` is exactly one diagnostic, not two (member + ident).
        let linter = create_linter();
        let result = linter.lint("this.$listeners", 0);
        assert_eq!(result.error_count, 1);
    }

    #[test]
    fn test_invalid_template_dollar_listeners() {
        let result = Linter::new()
            .with_enabled_rules(Some(vec![META.name.into()]))
            .lint_sfc(
                "<template><Child v-on=\"$listeners\" /></template><script>export default {}</script>",
                "Forwarder.vue",
            );
        assert_eq!(result.error_count, 1, "{:#?}", result.diagnostics);
    }

    #[test]
    fn test_invalid_template_dollar_listeners_with_options_mixins() {
        let result = Linter::new()
            .with_enabled_rules(Some(vec![META.name.into()]))
            .lint_sfc(
                "<template><Child v-on=\"$listeners\" /></template><script>export default { mixins: [Locale] }</script>",
                "Forwarder.vue",
            );
        assert_eq!(result.error_count, 1, "{:#?}", result.diagnostics);
    }

    #[test]
    fn test_invalid_template_dollar_listeners_in_multiline_object_assign() {
        let result = Linter::new()
            .with_enabled_rules(Some(vec![META.name.into()]))
            .lint_sfc(
                r#"<template>
  <input
    v-on="
      Object.assign({}, {
        input: handleInput,
      }, $listeners)
    "
  />
</template>
<script>
export default { methods: { handleInput() {} } };
</script>"#,
                "ButtonWithLabel.vue",
            );
        assert_eq!(result.error_count, 1, "{:#?}", result.diagnostics);
    }
}
