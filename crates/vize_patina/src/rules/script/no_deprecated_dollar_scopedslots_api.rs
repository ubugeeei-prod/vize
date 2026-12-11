//! script/no-deprecated-dollar-scopedslots-api
//!
//! Disallow the `$scopedSlots` instance property, which was removed in Vue 3.
//!
//! ## Rationale
//!
//! In Vue 2, `this.$scopedSlots` exposed scoped slots while `this.$slots`
//! exposed only non-scoped slots. Vue 3 unified the two: every slot is now a
//! function, so `this.$scopedSlots` was removed and `this.$slots` should be
//! used instead. This is an opt-in Vue 2 -> 3 migration rule.
//! Template reads reuse canonical component references and authenticated bindings.
//!
//! ## Examples
//!
//! ### Invalid
//! ```ts
//! const header = this.$scopedSlots.header
//! render($scopedSlots.default)
//! ```
//!
//! ### Valid
//! ```ts
//! const header = this.$slots.header
//! render($slots.default)
//! ```

use super::{ScriptLintResult, ScriptRule, ScriptRuleMeta, ScriptTemplateRule, SfcScriptContext};
use crate::diagnostic::{LintDiagnostic, Severity};
use crate::script_pass::{NodeRule, PassRule, ScriptPass, TypeSyntax, Walk};
use oxc_ast::ast::{Expression, Program, StaticMemberExpression};
use oxc_ast::{AstKind, AstType};
use oxc_span::Span;

/// The removed Vue 2 instance property this rule reports.
const SCOPED_SLOTS: &str = "$scopedSlots";

static META: ScriptRuleMeta = ScriptRuleMeta {
    name: "script/no-deprecated-dollar-scopedslots-api",
    description: "Disallow the $scopedSlots instance property removed in Vue 3 (use $slots)",
    default_severity: Severity::Error,
};

/// Disallow the `$scopedSlots` instance property (removed in Vue 3).
pub struct NoDeprecatedDollarScopedSlotsApi;

impl ScriptRule for NoDeprecatedDollarScopedSlotsApi {
    fn meta(&self) -> &'static ScriptRuleMeta {
        &META
    }

    #[inline]
    fn uses_ast(&self) -> bool {
        true
    }

    #[inline]
    fn uses_template_ast(&self) -> bool {
        true
    }

    fn template_check(&self) -> Option<&dyn ScriptTemplateRule> {
        Some(self)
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
            NoDeprecatedDollarScopedSlotsApiVisitor::new(offset, None),
            program,
            result,
        );
    }

    fn check_program_with_sfc<'a>(
        &self,
        program: &'a Program<'a>,
        _source: &str,
        offset: usize,
        sfc: SfcScriptContext<'_>,
        result: &mut ScriptLintResult,
    ) {
        ScriptPass::check(
            NoDeprecatedDollarScopedSlotsApiVisitor::new(offset, authored_template(sfc)),
            program,
            result,
        );
    }

    fn pass_rule<'a>(
        &'a self,
        _program: &'a Program<'a>,
        _source: &'a str,
        offset: usize,
        sfc: SfcScriptContext<'a>,
    ) -> Option<PassRule<'a>> {
        Some(NoDeprecatedDollarScopedSlotsApiVisitor::new(offset, authored_template(sfc)).into())
    }
}

/// The template source and offset whose authored `$scopedSlots` references
/// this rule reports when no parsed template surface carries them.
fn authored_template<'a>(sfc: SfcScriptContext<'a>) -> Option<(&'a str, u32)> {
    if (sfc.sole_script_block || !sfc.is_script_setup) && sfc.template_surface.is_none() {
        Some((sfc.template_source?, sfc.template_offset?))
    } else {
        None
    }
}

impl ScriptTemplateRule for NoDeprecatedDollarScopedSlotsApi {
    fn check_template(
        &self,
        references: &vize_croquis::drawer::TemplateReferences,
        component_bindings: &super::TemplateComponentBindings,
        offset: u32,
        result: &mut ScriptLintResult,
    ) {
        for reference in references.references() {
            if reference.name != SCOPED_SLOTS
                || reference.owner != vize_croquis::drawer::TemplateReferenceOwner::ComponentContext
                || !component_bindings.can_report_component_reference(SCOPED_SLOTS)
            {
                continue;
            }
            let span = reference.span;
            let start = offset + span.start;
            let end = offset + span.end;
            if result.diagnostics.iter().any(|diagnostic| {
                diagnostic.rule_name == META.name
                    && diagnostic.start == start
                    && diagnostic.end == end
            }) {
                continue;
            }
            result.add_diagnostic(scoped_slots_diagnostic(start, end));
        }
    }
}

pub(crate) struct NoDeprecatedDollarScopedSlotsApiVisitor<'a> {
    offset: usize,
    result: ScriptLintResult,
    template: Option<(&'a str, u32)>,
}

impl<'a> NoDeprecatedDollarScopedSlotsApiVisitor<'a> {
    fn new(offset: usize, template: Option<(&'a str, u32)>) -> Self {
        Self {
            offset,
            result: ScriptLintResult::default(),
            template,
        }
    }
}

impl<'a> NoDeprecatedDollarScopedSlotsApiVisitor<'_> {
    fn on_static_member_expression(&mut self, it: &StaticMemberExpression<'a>) {
        if it.property.name.as_str() == SCOPED_SLOTS
            && matches!(
                it.object.get_inner_expression(),
                Expression::ThisExpression(_)
            )
        {
            self.push_diagnostic(it.property.span);
        }
    }
}

impl<'a> NodeRule<'a> for NoDeprecatedDollarScopedSlotsApiVisitor<'_> {
    const ENTER: &'static [AstType] = &[AstType::StaticMemberExpression];
    const TYPES: TypeSyntax = TypeSyntax::All;

    fn enter(&mut self, kind: AstKind<'a>, _result: &mut ScriptLintResult) -> Walk {
        if let AstKind::StaticMemberExpression(it) = kind {
            self.on_static_member_expression(it);
        }
        Walk::Children
    }

    fn finish(&mut self, result: &mut ScriptLintResult) {
        result.extend(std::mem::take(&mut self.result));
        let Some((template, template_offset)) = self.template else {
            return;
        };
        for span in authored_directive_references(template, SCOPED_SLOTS) {
            let start = template_offset + span.start;
            let end = template_offset + span.end;
            if result.diagnostics.iter().any(|diagnostic| {
                diagnostic.rule_name == META.name
                    && diagnostic.start == start
                    && diagnostic.end == end
            }) {
                continue;
            }
            result.add_diagnostic(scoped_slots_diagnostic(start, end));
        }
    }
}

impl NoDeprecatedDollarScopedSlotsApiVisitor<'_> {
    fn push_diagnostic(&mut self, span: Span) {
        let start = self.offset as u32 + span.start;
        let end = self.offset as u32 + span.end;
        self.result
            .add_diagnostic(scoped_slots_diagnostic(start, end));
    }
}

fn scoped_slots_diagnostic(start: u32, end: u32) -> LintDiagnostic {
    LintDiagnostic::error(
        META.name,
        "`$scopedSlots` was removed in Vue 3",
        start,
        end,
    )
    .with_help(
        "Replace `$scopedSlots` with `$slots`. In Vue 3 every slot is a function, so the separate scoped-slots property no longer exists.",
    )
}

fn authored_directive_references(source: &str, name: &str) -> Vec<Span> {
    let mut spans = Vec::new();
    for (start, _) in source.match_indices(name) {
        let end = start + name.len();
        let boundary = |byte: u8| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'$');
        if source
            .as_bytes()
            .get(start.wrapping_sub(1))
            .is_some_and(|byte| boundary(*byte))
            || source
                .as_bytes()
                .get(end)
                .is_some_and(|byte| boundary(*byte))
        {
            continue;
        }
        let Some(open) = source.get(..start).and_then(|prefix| prefix.rfind('<')) else {
            continue;
        };
        if source
            .get(open..start)
            .is_some_and(|prefix| prefix.contains('>'))
        {
            continue;
        }
        let Some(equals) = source
            .get(open..start)
            .and_then(|prefix| prefix.rfind('='))
            .map(|relative| open + relative)
        else {
            continue;
        };
        let attribute_start = source
            .get(open..equals)
            .and_then(|prefix| prefix.rfind(char::is_whitespace))
            .map_or(open + 1, |relative| open + relative + 1);
        let attribute = source.get(attribute_start..equals).unwrap_or_default();
        if !attribute.starts_with(':')
            && !attribute.starts_with('@')
            && !attribute.starts_with('#')
            && !attribute.starts_with("v-")
        {
            continue;
        }
        let value_prefix = source
            .get(equals + 1..start)
            .unwrap_or_default()
            .trim_start();
        let Some(quote @ ('\'' | '"')) = value_prefix.chars().next() else {
            continue;
        };
        if !source
            .get(start..)
            .is_some_and(|suffix| suffix.find(quote).is_some())
        {
            continue;
        }
        spans.push(Span::new(start as u32, end as u32));
    }
    spans
}

#[cfg(test)]
mod tests {
    use super::{META, NoDeprecatedDollarScopedSlotsApi};
    use crate::linter::Linter;
    use crate::rules::script::ScriptLinter;

    fn create_linter() -> ScriptLinter {
        let mut linter = ScriptLinter::new();
        linter.add_rule(Box::new(NoDeprecatedDollarScopedSlotsApi));
        linter
    }

    fn lint(source: &str) -> crate::rules::script::ScriptLintResult {
        create_linter().lint(source, 0)
    }

    #[test]
    fn test_valid_dollar_slots() {
        // The Vue 3 replacement must not be flagged.
        let result = lint("const header = this.$slots.header");
        assert_eq!(result.error_count, 0);
    }

    #[test]
    fn test_valid_unrelated_members() {
        let source = r#"
const a = this.$attrs
const b = this.$props
const c = this.$emit
const slots = useSlots()
"#;
        let result = lint(source);
        assert_eq!(result.error_count, 0);
    }

    #[test]
    fn test_valid_unrelated_property_name() {
        // A property merely containing the substring must not match.
        let result = lint("const x = this.$scopedSlotsHelper");
        assert_eq!(result.error_count, 0);
    }

    #[test]
    fn test_invalid_this_scoped_slots() {
        let result = lint("const header = this.$scopedSlots.header");
        assert_eq!(result.error_count, 1);
    }

    #[test]
    fn test_invalid_template_dollar_scoped_slots() {
        let result = Linter::new()
            .with_enabled_rules(Some(vec![META.name.into()]))
            .lint_sfc(
                "<template><slot v-if=\"$scopedSlots.default\" /></template><script>export default {}</script>",
                "Forwarder.vue",
            );
        assert_eq!(result.error_count, 1, "{:#?}", result.diagnostics);
    }

    #[test]
    fn test_invalid_template_only_dollar_scoped_slots() {
        let result = Linter::new()
            .with_enabled_rules(Some(vec![META.name.into()]))
            .lint_sfc(
                "<template><slot v-if=\"$scopedSlots.default\" /></template>",
                "Forwarder.vue",
            );
        assert_eq!(result.error_count, 1, "{:#?}", result.diagnostics);
    }

    #[test]
    fn test_invalid_template_computed_dollar_scoped_slots() {
        let result = Linter::new()
            .with_enabled_rules(Some(vec![META.name.into()]))
            .lint_sfc(
                "<template><slot v-if=\"$scopedSlots['default']\" /></template><script>export default {}</script>",
                "Forwarder.vue",
            );
        assert_eq!(result.error_count, 1, "{:#?}", result.diagnostics);
    }

    #[test]
    fn reports_scoped_slots_beside_component_registrations_and_slot_names() {
        let result = Linter::new()
            .with_enabled_rules(Some(vec![META.name.into()]))
            .lint_sfc(
                r#"<template>
  <md-table-thead v-if="$scopedSlots['md-table-row']" />
  <slot name="md-table-row" />
</template>
<script>
import MdTableThead from './MdTableThead'
export default { components: { MdTableThead } }
</script>"#,
                "MdTable.vue",
            );
        assert_eq!(result.error_count, 1, "{:#?}", result.diagnostics);
    }

    #[test]
    fn test_invalid_template_dollar_scoped_slots_with_options_mixins() {
        let result = Linter::new()
            .with_enabled_rules(Some(vec![META.name.into()]))
            .lint_sfc(
                "<template><Child :render=\"$scopedSlots.default\" /></template><script>export default { mixins: [Locale] }</script>",
                "Forwarder.vue",
            );
        assert_eq!(result.error_count, 1, "{:#?}", result.diagnostics);
    }

    #[test]
    fn test_valid_non_instance_scoped_slots_member() {
        let result = lint("const footer = ctx.$scopedSlots.footer");
        assert_eq!(result.error_count, 0);
    }

    #[test]
    fn test_valid_bare_identifier_reference() {
        let source = r#"
const { $scopedSlots } = this
render($scopedSlots.default)
"#;
        // One binding-pattern occurrence (not a reference) plus one reference
        // usage; the destructuring target is a binding identifier, so only the
        // `render(...)` argument is an `IdentifierReference`.
        let result = lint(source);
        assert_eq!(result.error_count, 0);
    }

    #[test]
    fn test_valid_computed_string_key() {
        let result = lint(r#"const header = this["$scopedSlots"].header"#);
        assert_eq!(result.error_count, 0);
    }

    #[test]
    fn test_only_reports_direct_instance_occurrences() {
        let source = r#"
const a = this.$scopedSlots.header
const b = ctx.$scopedSlots.footer
"#;
        let result = lint(source);
        assert_eq!(result.error_count, 1);
    }

    #[test]
    fn test_reports_property_span() {
        let result = lint("const header = this.$scopedSlots.header");
        assert_eq!(result.diagnostics.len(), 1);
        let diag = &result.diagnostics[0];
        let start = source_index("const header = this.$scopedSlots.header", "$scopedSlots");
        assert_eq!(diag.start, start as u32);
        assert_eq!(diag.end, (start + "$scopedSlots".len()) as u32);
    }

    fn source_index(haystack: &str, needle: &str) -> usize {
        haystack.find(needle).expect("needle present in source")
    }
}
