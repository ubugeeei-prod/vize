//! a11y/no-refer-to-non-existent-id
//!
//! Disallow ID reference attributes that point to non-existent IDs in the
//! same template. Based on markuplint's `no-refer-to-non-existent-id` rule.
//!
//! Attributes like `for`, `aria-labelledby`, `aria-describedby`, etc.
//! reference other elements by their `id` attribute. If the referenced ID
//! does not exist in the template, the association is broken.
//!
//! ## Examples
//!
//! ### Invalid
//! ```vue
//! <template>
//!   <label for="nonexistent">Name:</label>
//!   <input id="name-input" />
//! </template>
//! ```
//!
//! ### Valid
//! ```vue
//! <template>
//!   <label for="name-input">Name:</label>
//!   <input id="name-input" />
//! </template>
//! ```

use vize_ast::RootNode;
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::{LintDiagnostic, Severity};
use vize_linter_rule::markup::{MarkupContext, MarkupDocument, MarkupRule, MarkupTraversal};
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};
use vize_semantic::croquis::ElementIdKind;
use vize_shared_lib::FxHashSet;
use vize_shared_lib::String;
use vize_shared_lib::ToCompactString;

static META: RuleMeta = RuleMeta {
    name: "a11y/no-refer-to-non-existent-id",
    description: "Disallow references to non-existent IDs",
    category: RuleCategory::Accessibility,
    fixable: false,
    default_severity: Severity::Warning,
};

/// Pre-collected reference info (to avoid borrow conflicts with LintContext)
struct IdRefCheck {
    /// IDs being referenced (single or multi)
    ids: Vec<String>,
    /// Kind of reference
    kind_str: &'static str,
    /// Location info
    start: u32,
    end: u32,
}

#[derive(Default)]
/// Implements the `a11y/no-refer-to-non-existent-id` lint rule.
pub struct NoReferToNonExistentId;

impl MarkupRule for NoReferToNonExistentId {
    fn name(&self) -> &'static str {
        META.name
    }

    fn traversal(&self) -> MarkupTraversal {
        MarkupTraversal::Document
    }

    fn enter_document(&self, ctx: &mut MarkupContext<'_, '_>, _document: &MarkupDocument) {
        report(ctx.lint());
    }
}

impl Rule for NoReferToNonExistentId {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn as_markup_rule(&self) -> Option<&dyn MarkupRule> {
        Some(self)
    }

    /// The JSX fallback never attached analysis, so the rule stays silent there.
    fn jsx_needs_lowering(&self) -> bool {
        true
    }

    fn run_on_template<'a>(&self, ctx: &mut LintContext<'a>, _root: &RootNode<'a>) {
        report(ctx);
    }
}

/// Every static reference whose target ID the template never defines.
fn report(ctx: &mut LintContext<'_>) {
    // Phase 1: collect data from analysis (immutable borrow of ctx)
    let (defined_ids, ref_checks) = {
        let Some(analysis) = ctx.analysis() else {
            return;
        };

        // Collect all statically defined IDs, including a component's `for`
        // prop, which the component may render as its control's `id`.
        let defined_ids: FxHashSet<String> = analysis
            .element_ids
            .iter()
            .filter(|info| info.kind.may_define() && info.is_static)
            .map(|info| info.value.to_compact_string())
            .collect();

        // Collect all references to check
        let ref_checks: Vec<IdRefCheck> = analysis
            .element_ids
            .iter()
            .filter(|info| info.kind.is_reference() && info.is_static)
            .map(|info| {
                let is_multi_id = matches!(info.kind, ElementIdKind::AriaReference);
                let ids = if is_multi_id {
                    info.value
                        .split_whitespace()
                        .map(|s| s.to_compact_string())
                        .collect()
                } else {
                    vec![info.value.to_compact_string()]
                };
                IdRefCheck {
                    ids,
                    kind_str: info.kind.as_str(),
                    start: info.start,
                    end: info.end,
                }
            })
            .collect();

        (defined_ids, ref_checks)
    };

    // Phase 2: report diagnostics (mutable borrow of ctx)
    for check in &ref_checks {
        for id in &check.ids {
            if !defined_ids.contains(id.as_str()) {
                let message = ctx.t_fmt(
                    "a11y/no-refer-to-non-existent-id.message",
                    &[("id", id.as_str()), ("kind", check.kind_str)],
                );
                let help = ctx.t("a11y/no-refer-to-non-existent-id.help");
                let diag = LintDiagnostic::warn(META.name, message, check.start, check.end)
                    .with_help(help.into_owned());
                ctx.report(diag);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::NoReferToNonExistentId;
    use vize_linter::Linter;
    use vize_linter::RuleRegistry;

    fn create_linter() -> Linter {
        let mut registry = RuleRegistry::new();
        registry.register(Box::new(NoReferToNonExistentId));
        Linter::with_registry(registry)
    }

    #[test]
    fn test_valid_matching_for_id() {
        let linter = create_linter();
        // Without semantic analysis, the rule is a no-op
        let result = linter.lint_template(
            r#"<label for="name">Name:</label><input id="name" />"#,
            "test.vue",
        );
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_valid_no_references() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<div>Hello</div>"#, "test.vue");
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_valid_dynamic_reference() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<label :for="inputId">Name:</label>"#, "test.vue");
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_invalid_missing_for_id() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<label for="email">Email</label>"#, "test.vue");
        assert_eq!(result.warning_count, 1);
    }

    #[test]
    fn test_valid_component_anchor_prop() {
        let linter = create_linter();
        let result = linter.lint_template(
            r#"<QTooltip anchor="bottom middle">Help</QTooltip>"#,
            "test.vue",
        );
        assert_eq!(result.warning_count, 0);
    }

    #[test]
    fn test_component_for_may_define_the_id() {
        let linter = create_linter();
        let result = linter.lint_template(
            r#"<label for="name">Name</label><MyInput for="name" />"#,
            "test.vue",
        );
        assert_eq!(result.warning_count, 0);
        let result = linter.lint_template(
            r#"<label for="name">Name</label><MyInput :for="'name'" />"#,
            "test.vue",
        );
        assert_eq!(result.warning_count, 0);
        let result = linter.lint_template(r#"<MyInput for="unrendered" />"#, "test.vue");
        assert_eq!(result.warning_count, 0);
        let result = linter.lint_template(
            r#"<label for="name">Name</label><MyInput id="name" />"#,
            "test.vue",
        );
        assert_eq!(result.warning_count, 0);
        let result = linter.lint_template(
            r#"<label for="name">Name</label><input for="name" />"#,
            "test.vue",
        );
        assert_eq!(result.warning_count, 2);
        let result = linter.lint_template(r#"<MyInput aria-describedby="missing" />"#, "test.vue");
        assert_eq!(result.warning_count, 1);
    }

    #[test]
    fn test_invalid_native_anchor_attribute() {
        let linter = create_linter();
        let result = linter.lint_template(r#"<button anchor="menu">Open</button>"#, "test.vue");
        assert_eq!(result.warning_count, 1);
    }
}
