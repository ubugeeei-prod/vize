//! Rule-name sets that gate shared analysis work in the lint engine.
//!
//! A rule must appear in a set to receive the work that set unlocks:
//!
//! - [`SEMANTIC_TEMPLATE_RULES`]: rules whose `run_on_template` pass needs the
//!   template semantic analysis (`LintContext::has_analysis`). Omitting a rule
//!   here means its template pass returns before the rule body runs.
//! - [`SHARED_SFC_DESCRIPTOR_RULES`]: rules that consume SFC descriptor
//!   metadata, so the outer SFC path parses the descriptor once up front
//!   instead of letting each rule re-parse the file.

use crate::linter::config::Linter;

impl Linter {
    pub(super) fn has_active_semantic_template_rules(&self) -> bool {
        SEMANTIC_TEMPLATE_RULES
            .iter()
            .copied()
            .any(|rule_name| self.registry.has_rule(rule_name) && self.is_rule_enabled(rule_name))
    }
}

pub(super) const SEMANTIC_TEMPLATE_RULES: &[&str] = &[
    "vue/no-template-shadow",
    "vue/no-unused-vars",
    "vue/no-unused-setup-bindings",
    "vue/no-unused-components",
    "vue/require-component-registration",
    "vue/component-name-in-template-casing",
    "vue/no-undefined-refs",
    "vue/no-mutating-props",
    "vue/no-unused-properties",
    "vue/no-unused-refs",
    "vue/prop-name-casing",
    "a11y/no-refer-to-non-existent-id",
    "ecosystem/router-link-require-to",
    "ssr/no-browser-globals-in-ssr",
];

pub(super) const SHARED_SFC_DESCRIPTOR_RULES: &[&str] = &[
    "vue/block-lang",
    "vue/max-lines-per-block",
    "vue/max-props",
    "vue/no-restricted-block",
    "vue/no-restricted-call-after-await",
    "vue/no-restricted-component-names",
    "vue/no-restricted-component-options",
    "vue/no-restricted-props",
    "vue/no-unsupported-features",
    "vue/dot-notation",
    "vue/eqeqeq",
    "vue/no-console",
    "vue/no-implicit-coercion",
    "vue/no-irregular-whitespace",
    "vue/no-loss-of-precision",
    "vue/no-multi-spaces",
    "vue/no-negated-condition",
    "vue/no-useless-concat",
    "vue/object-shorthand",
    "vue/prefer-template",
    "vue/quote-props",
    "vue/enforce-style-attribute",
    "vue/next-tick-style",
    "vue/no-content-outside-block",
    "vue/no-define-model-default",
    "vue/no-props-shadow",
    "vue/no-shadow-native-events",
    "vue/prefer-single-event-payload",
    "vue/require-default-export",
    "vue/require-macro-variable-name",
    "vue/require-prop-comment",
    "vue/sort-keys",
    "vue/html-quotes",
    "vue/component-definition-name-casing",
    "vue/match-component-file-name",
    "vue/multi-word-component-names",
    "vue/no-array-index-key",
    "vue/no-deprecated-functional-template",
    "ssr/no-browser-globals-in-ssr",
    "vue/no-mutating-props",
    "vue/no-reserved-component-names",
    "vue/no-root-v-if",
    "vue/no-unused-properties",
    "vue/no-unused-refs",
    "vue/prop-name-casing",
    "vue/max-template-complexity",
    "vue/no-unused-script-vars",
    "vue/no-unused-setup-bindings",
    "vue/prefer-const",
    "vue/sfc-element-order",
    "vue/require-scoped-style",
    "vue/single-style-block",
    "vue/valid-template-root",
    "vue/no-src-attribute",
    "vue/no-preprocessor-lang",
    "vue/no-template-lang",
    "vue/warn-custom-block",
    "vue/warn-custom-directive",
    "a11y/no-redundant-roles",
    "ecosystem/void-link-require-href",
    "ecosystem/void-link-valid-method",
];

#[cfg(test)]
mod tests {
    use std::collections::BTreeSet;

    use super::{SEMANTIC_TEMPLATE_RULES, SHARED_SFC_DESCRIPTOR_RULES};
    use crate::rule::RuleRegistry;

    #[test]
    fn engine_rule_name_sets_only_name_dispatchable_rules() {
        let mut available: BTreeSet<_> = RuleRegistry::with_all()
            .rule_names()
            .iter()
            .copied()
            .collect();
        available.extend(
            RuleRegistry::with_opt_in_rules()
                .rule_names()
                .iter()
                .copied(),
        );
        let missing: Vec<&str> = SEMANTIC_TEMPLATE_RULES
            .iter()
            .chain(SHARED_SFC_DESCRIPTOR_RULES)
            .copied()
            .filter(|name| !available.contains(name))
            .collect();
        assert_eq!(
            missing,
            Vec::<&str>::new(),
            "engine rule-name sets must only name rules a registry can instantiate"
        );
    }
}

impl crate::linter::config::Linter {
    pub(crate) fn has_unused_bindings_demand(&self) -> bool {
        self.registry.has_rule("vue/no-unused-setup-bindings")
            && self.is_rule_enabled("vue/no-unused-setup-bindings")
    }

    /// The demand-only relations this configuration's rules read.
    pub(crate) fn read_demand(&self) -> ReadDemand {
        ReadDemand {
            unused: self.has_unused_bindings_demand(),
            template_reads: crate::linter::script_rules::has_template_read_demand(self),
        }
    }
}

/// Relations the binding analysis populates only for a rule that reads them.
#[derive(Clone, Copy, Default)]
pub(crate) struct ReadDemand {
    /// Setup bindings nothing reads (`vue/no-unused-setup-bindings`).
    pub unused: bool,
    /// Script names the template and `<style>` `v-bind()` read.
    pub template_reads: bool,
}

impl ReadDemand {
    fn options(self, derived: bool) -> SfcCroquisOptions {
        let options = SfcCroquisOptions::lint_demand();
        let options = if self.unused {
            options.with_unused_bindings()
        } else {
            options
        };
        let options = if self.template_reads {
            options.with_template_binding_reads()
        } else {
            options
        };
        if derived {
            options.with_derived_template()
        } else {
            options
        }
    }
}

use crate::context::TemplateDocumentKind;
use crate::linter::sfc_scripts::SfcScripts;
use crate::markup::LintInput;
use vize_compiler_sfc::croquis::SfcCroquisOptions;
use vize_semantic::Croquis;
use vize_shared_lib::dialect::VueDialect;

/// Document-level inputs shared by the template-rule passes.
///
/// Bundles the optional SFC descriptor with the resolved [`VueDialect`] so the
/// rule context can gate dialect-specific rules (e.g. petite-vue keyless
/// `v-for`) without growing the already-wide pass signatures.
#[derive(Clone, Copy)]
pub(crate) struct TemplateRuleEnv<'a> {
    pub sfc_descriptor: Option<&'a vize_compiler_sfc::SfcDescriptor<'a>>,
    pub sfc_scripts: Option<&'a dyn crate::linter::sfc_scripts::ScriptParses>,
    pub art_script_analysis: Option<&'a Croquis>,
    /// Completed Davinci petite-vue meaning for standalone HTML, when admitted.
    pub petite_document: Option<&'a vize_ir_l2::dialect::petite::PetiteDocument<'a, 'a>>,
    /// Exact-node pragmas are applied after all complete-SFC producers join.
    pub defer_exact_suppressions: bool,
    pub dialect: VueDialect,
    /// Container semantics visible to rules that distinguish Vue from HTML.
    pub document_kind: TemplateDocumentKind,
    /// Markup rules `lint_sfc` runs on the L2 facade instead of the visitor.
    /// Empty on the raw-template and standalone-HTML lanes.
    pub facade_rules: &'static [&'static str],
}

/// Where an SFC's imported macro types resolve: its path, and the disk view a
/// run shares across files (`None` reads a fresh view for this SFC).
#[derive(Clone)]
pub(crate) struct MacroTypeResolution<'a> {
    pub filename: std::borrow::Cow<'a, str>,
    pub sources: Option<&'a vize_compiler_sfc::script::TypeSourceSnapshot>,
}

impl<'a> MacroTypeResolution<'a> {
    /// `filename`'s resolution through the run's view, if the linter has one.
    pub(crate) fn new(
        sources: Option<&'a crate::linter::run_type_sources::RunTypeSources>,
        filename: &'a str,
    ) -> Self {
        Self {
            filename: sources.map_or(std::borrow::Cow::Borrowed(filename), |sources| {
                sources.importer(filename)
            }),
            sources: sources.map(|sources| &sources.snapshot),
        }
    }
}

pub(crate) fn analyze_descriptor_for_lint(
    scripts: &SfcScripts<'_>,
    template: Option<&LintInput<'_>>,
    resolve: Option<MacroTypeResolution<'_>>,
    demand: ReadDemand,
    derived: bool,
) -> Croquis {
    analyze_descriptor_for_lint_with_template(scripts, template, resolve, demand, derived)
}

pub(crate) fn analyze_descriptor_for_lint_with_template(
    scripts: &SfcScripts<'_>,
    template: Option<&LintInput<'_>>,
    resolve: Option<MacroTypeResolution<'_>>,
    demand: ReadDemand,
    derived: bool,
) -> Croquis {
    let options = demand.options(derived);
    let template = template.map(crate::markup::LintInput::lint_template);
    match resolve {
        Some(resolve) => {
            vize_compiler_sfc::croquis::analyze_sfc_descriptor_with_lint_template_resolved(
                scripts,
                template,
                options,
                &resolve.filename,
                resolve.sources,
            )
        }
        None => vize_compiler_sfc::croquis::analyze_sfc_descriptor_with_lint_template(
            scripts, template, options,
        ),
    }
}

/// Request positive authored reads within the existing single descriptor draw.
pub(super) fn analyze_descriptor_for_component_reads(
    scripts: &SfcScripts<'_>,
    template: Option<&LintInput<'_>>,
    resolve: Option<MacroTypeResolution<'_>>,
    demand: ReadDemand,
    derived: bool,
) -> Croquis {
    if scripts
        .descriptor()
        .script_setup
        .as_ref()
        .is_none_or(|script| {
            script.src.is_some()
                || script
                    .lang
                    .as_deref()
                    .is_some_and(|lang| !matches!(lang, "js" | "ts" | "jsx" | "tsx"))
        })
    {
        return analyze_descriptor_for_lint_with_template(
            scripts, template, resolve, demand, derived,
        );
    }
    let options = demand.options(derived);
    let template = template.map(crate::markup::LintInput::lint_template);
    let (mut analysis, packet) = match resolve {
        Some(resolve) => {
            vize_compiler_sfc::croquis::analyze_sfc_descriptor_with_lint_template_and_occurrences_resolved(
                scripts,
                template,
                options,
                &resolve.filename,
                resolve.sources,
            )
        }
        None => {
            vize_compiler_sfc::croquis::analyze_sfc_descriptor_with_lint_template_and_occurrences(
                scripts, template, options,
            )
        }
    };
    let component_reads = analysis.croquis.authored_component_reads_are_qualified();
    // Preserve the complete editor refusal separately from independently
    // source-witnessed positive reads admitted by the original SFC wrapper.
    analysis.croquis.retain_authored_binding_reads(packet);
    analysis
        .croquis
        .qualify_authored_component_reads(component_reads);
    analysis.croquis
}
