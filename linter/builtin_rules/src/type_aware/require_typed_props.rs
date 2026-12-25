//! type/require-typed-props
//!
//! Require type definition for defineProps macro.
//!
//! This rule requires semantic analysis to check if defineProps uses
//! TypeScript type parameter or runtime declaration.
//!
//! ## Examples
//!
//! ### Invalid (no type information)
//! ```vue
//! <script setup>
//! // Runtime-only props without type
//! const props = defineProps(['msg', 'count'])
//! </script>
//! ```
//!
//! ### Valid (with type parameter)
//! ```vue
//! <script setup lang="ts">
//! interface Props {
//!   msg: string
//!   count?: number
//! }
//! const props = defineProps<Props>()
//! </script>
//! ```
//!
//! ### Valid (with withDefaults)
//! ```vue
//! <script setup lang="ts">
//! interface Props {
//!   msg: string
//!   count?: number
//! }
//! const props = withDefaults(defineProps<Props>(), {
//!   count: 0
//! })
//! </script>
//! ```
//!
//! ### Valid (runtime declaration with type annotation)
//! ```vue
//! <script setup>
//! const props = defineProps({
//!   msg: { type: String, required: true },
//!   count: { type: Number, default: 0 }
//! })
//! </script>
//! ```

use vize_ast::RootNode;
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::Severity;
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};

static META: RuleMeta = RuleMeta {
    name: "type/require-typed-props",
    description: "Require type definition for defineProps",
    category: RuleCategory::TypeAware,
    fixable: false,
    default_severity: Severity::Warning,
};

/// Require typed props rule
#[derive(Default)]
pub struct RequireTypedProps {
    /// Whether to allow runtime-only array syntax (e.g., defineProps(['msg']))
    pub allow_array_syntax: bool,
}

impl RequireTypedProps {
    /// Create a new rule with default settings
    pub fn new() -> Self {
        Self::default()
    }

    /// Allow runtime-only array syntax
    pub fn allow_array_syntax(mut self) -> Self {
        self.allow_array_syntax = true;
        self
    }
}

impl Rule for RequireTypedProps {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn template_hooks(&self) -> vize_linter_rule::rule::RuleHooks {
        vize_linter_rule::rule::RuleHooks::TEMPLATE
    }

    fn run_on_template<'a>(&self, ctx: &mut LintContext<'a>, _root: &RootNode<'a>) {
        // Skip if no analysis available
        if !ctx.has_analysis() {
            return;
        }

        let Some(analysis) = ctx.analysis() else {
            return;
        };
        let props = analysis.macros.props();

        // Check if there are any props
        if props.is_empty() {
            return;
        }

        // Find the defineProps macro call to check if it has type args
        let define_props_call = analysis
            .macros
            .all_calls()
            .iter()
            .find(|c| matches!(c.kind, vize_semantic::macros::MacroKind::DefineProps));

        // If defineProps has type arguments, all props are typed
        if let Some(call) = define_props_call
            && call.type_args.is_some()
        {
            return;
        }

        // Check each prop for runtime type information
        for prop in props {
            // Skip if runtime type is specified
            if prop.prop_type.is_some() {
                continue;
            }

            // Allow array syntax if configured
            if self.allow_array_syntax {
                continue;
            }

            // The call span is script-relative (croquis macro analysis): report
            // it through the script frame, not the template one (FP-1).
            // Get position from the defineProps call if available
            if let Some(call) = define_props_call {
                ctx.report_in_script(
                    vize_linter_rule::diagnostic::LintDiagnostic::warn(
                        ctx.current_rule,
                        "Prop should have a type definition",
                        call.start,
                        call.end,
                    )
                    .with_help("Use TypeScript type parameter: defineProps<{ msg: string }>()"),
                );
                // Only report once per defineProps call
                return;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::RequireTypedProps;
    use vize_linter_rule::rule::{Rule, RuleCategory};

    #[test]
    fn test_meta() {
        let rule = RequireTypedProps::default();
        assert_eq!(rule.meta().name, "type/require-typed-props");
        assert_eq!(rule.meta().category, RuleCategory::TypeAware);
    }
}
