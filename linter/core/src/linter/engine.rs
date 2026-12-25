//! Lint execution engine.
//!
//! Contains the core linting methods: single-file template linting,
//! full SFC linting with template extraction, and batch file processing.
//!
//! - [`parse_diagnostics`]: parser-error to lint-diagnostic translation
//! - [`template_extract`]: ultra-fast `<template>` block extraction
//! - [`ecosystem_hint`]: source heuristics for ecosystem template rules
//! - [`tag_scan`]: shared byte-oriented tag scanning primitives
//! - [`rule_sets`]: rule-name sets gating shared analysis work

#[cfg(not(target_arch = "wasm32"))]
mod batch;
#[cfg(not(target_arch = "wasm32"))]
pub use batch::PreparedLint;
mod ecosystem_hint;
mod jsx;
mod jsx_lowering;
mod markup;
mod offset;
#[cfg(test)]
mod origin_tests;
mod parse_diagnostics;
mod rule_sets;
mod script;
mod sfc;
mod standalone;
mod tag_scan;
mod template;
mod template_extract;
#[cfg(any(test, feature = "test-support"))]
mod test_lanes;
mod tsrx;
mod unused_directives;

pub(crate) use template_extract::extract_template_fast;

use crate::preset::LintPreset;
use vize_compiler_sfc::{SfcParseOptions, parse_sfc};
use vize_linter_rule::markup::{MarkupRules, RankedMarkupRule};
use vize_linter_rule::{
    context::{LintContext, TemplateDocumentKind},
    diagnostic::LintSummary,
};
use vize_semantic::Croquis;
use vize_shared_lib::Allocator;
use vize_shared_lib::String;
use vize_shared_lib::ToCompactString;
use vize_shared_lib::dialect::VueDialect;
use vize_shared_lib::profile;

use super::PendingLintResult;
use super::config::Linter;
use vize_linter_rule::lint_result::LintResult;

use ecosystem_hint::source_may_contain_ecosystem_template_rule;
pub(crate) use offset::offset_pending_result;
pub(crate) use offset::offset_result;
use rule_sets::SHARED_SFC_DESCRIPTOR_RULES;

pub(crate) enum TemplateAnalysis<'a> {
    Disabled,
    Precomputed(&'a Croquis),
    Lazy,
}

pub(crate) struct SfcTemplateLintInput<'a> {
    pub filename: &'a str,
    pub template: &'a vize_compiler_sfc::SfcTemplateBlock<'a>,
    pub allocator: &'a Allocator,
    pub l2: &'a vize_linter_rule::markup::LintInput<'a>,
    pub descriptor: &'a vize_compiler_sfc::SfcDescriptor<'a>,
    pub analysis: TemplateAnalysis<'a>,
}

impl<'a> TemplateRuleEnv<'a> {
    /// A bare template: the SFC facade rules run on the facade here too.
    const fn bare(dialect: VueDialect) -> Self {
        Self {
            facade_rules: sfc::facade::RULES,
            ..Self::relief(dialect)
        }
    }

    const fn relief(dialect: VueDialect) -> Self {
        Self {
            sfc_descriptor: None,
            sfc_scripts: None,
            art_script_analysis: None,
            petite_document: None,
            defer_exact_suppressions: false,
            dialect,
            document_kind: TemplateDocumentKind::VueTemplate,
            facade_rules: &[],
        }
    }
}

pub(in crate::linter) use parse_diagnostics::BrokenScripts;
pub(crate) use rule_sets::TemplateRuleEnv;

impl Linter {
    fn template_rule_count_for_source(
        &self,
        template_source: &str,
        sfc_source: Option<&str>,
    ) -> usize {
        let Some(prefix) = self.registry.ecosystem_template_prefix() else {
            return self.registry.rules().len();
        };
        if !matches!(self.preset, Some(LintPreset::Ecosystem))
            || self.enabled_rules.is_some()
            || !self.disabled_rules.is_empty()
            || source_may_contain_ecosystem_template_rule(template_source, sfc_source)
        {
            return self.registry.rules().len();
        }

        prefix
    }

    fn lint_sfc_level<'a>(
        &'a self,
        source: &'a str,
        filename: &str,
        shared: Option<(
            &'a vize_compiler_sfc::SfcDescriptor<'a>,
            &'a dyn vize_linter_rule::script_parses::ScriptParses,
        )>,
    ) -> PendingLintResult {
        let capacity = (source.len() * 2).max(self.initial_capacity);
        let allocator = Allocator::with_capacity(capacity);
        let script_allocator = oxc_allocator::Allocator::default();
        let owned_descriptor;
        let owned_scripts;
        let shared = if !self.has_active_shared_sfc_descriptor_rules() {
            None
        } else if shared.is_some() {
            shared
        } else {
            owned_descriptor = profile!(
                "patina.sfc.level_rules.parse_sfc",
                parse_sfc(
                    source,
                    SfcParseOptions {
                        filename: filename.into(),
                        ..Default::default()
                    },
                )
                .ok()
            );
            owned_scripts = owned_descriptor.as_ref().map(|descriptor| {
                vize_linter_rule::script_parses::lint_scripts(&script_allocator, descriptor)
            });
            owned_descriptor.as_ref().zip(
                owned_scripts
                    .as_ref()
                    .map(|scripts| scripts as &dyn vize_linter_rule::script_parses::ScriptParses),
            )
        };
        let mut ctx = LintContext::with_locale(&allocator, source, filename, self.locale);
        ctx.set_rule_config(
            self.enabled_rules.as_ref(),
            &self.disabled_rules,
            &self.severity_overrides,
        );
        ctx.set_help_level(self.help_level);
        ctx.set_no_inline_config(self.no_inline_config);
        ctx.set_type_sources(self.run_type_sources());

        // SFC-level rules reuse the pipeline's descriptor and script parses; a
        // caller without them gets one parse here.
        if let Some((descriptor, scripts)) = shared {
            ctx.set_sfc_descriptor(descriptor);
            ctx.set_sfc_scripts(scripts);
        }

        profile!("patina.sfc.rules.run_on_sfc", {
            for (rule, rule_name) in self
                .registry
                .rules()
                .iter()
                .zip(self.rule_names().iter().copied())
            {
                ctx.current_rule = rule_name;
                rule.run_on_sfc(&mut ctx);
            }
        });

        let error_count = ctx.error_count();
        let warning_count = ctx.warning_count();
        let mut diagnostics = ctx.into_entries();
        diagnostics.sort_unstable_by_key(|diagnostic| (diagnostic.start, diagnostic.end));

        PendingLintResult {
            filename: filename.to_compact_string(),
            diagnostics,
            error_count,
            warning_count,
        }
    }

    pub(crate) fn merge_pending_results(
        left: impl Into<PendingLintResult>,
        right: impl Into<PendingLintResult>,
    ) -> PendingLintResult {
        PendingLintResult::merge(left.into(), right.into())
    }

    pub(crate) fn has_resolved_macro_type_demand(&self) -> bool {
        const TEMPLATE_RULES: &[&str] = &[
            "vue/no-unused-properties",
            "vue/prop-name-casing",
            "vue/no-mutating-props",
            "vue/no-undefined-refs",
            "vue/no-template-shadow",
        ];
        super::script_rules::has_resolved_macro_type_demand(self)
            || TEMPLATE_RULES.iter().copied().any(|rule_name| {
                self.registry.has_rule(rule_name) && self.is_rule_enabled(rule_name)
            })
    }

    fn has_active_shared_sfc_descriptor_rules(&self) -> bool {
        SHARED_SFC_DESCRIPTOR_RULES
            .iter()
            .copied()
            .any(|rule_name| self.registry.has_rule(rule_name) && self.is_rule_enabled(rule_name))
    }

    fn needs_sfc_descriptor_for_lint(&self) -> bool {
        // Parse once for consumers that share the descriptor.
        self.has_active_shared_sfc_descriptor_rules()
            || self.compatibility_template_parse_enabled()
            || super::script_rules::has_active_builtin_script_rules(self)
            || super::css_rules::has_active_builtin_css_rules(self)
            || self.has_active_semantic_template_rules()
            || {
                #[cfg(not(target_arch = "wasm32"))]
                {
                    super::native_type_aware::has_active_type_aware_rules(self)
                }
                #[cfg(target_arch = "wasm32")]
                {
                    false
                }
            }
    }

    /// Lint a Vue template source.
    #[inline]
    pub fn lint_template(&self, source: &str, filename: &str) -> LintResult {
        // Create allocator sized for source (rough heuristic: 4x source size)
        let capacity = (source.len() * 4).max(self.initial_capacity);
        let allocator = Allocator::with_capacity(capacity);

        self.lint_template_with_allocator(&allocator, source, filename)
    }

    /// Lint JSX/TSX source.
    ///
    /// Markup rules ([`Rule::as_markup_rule`](vize_linter_rule::rule::Rule::as_markup_rule))
    /// run over the L2 facade, the P2-16 projection of each render root.
    /// [`Rule::jsx_needs_lowering`](vize_linter_rule::rule::Rule::jsx_needs_lowering) only
    /// partitions that walk so each rule runs once. A root the projection
    /// refuses keeps the lowered Relief document. Rules with no markup entry
    /// point use that lowering as the legacy fallback.
    pub fn lint_jsx(
        &self,
        source: &str,
        filename: &str,
        lang: vize_compiler_jsx::JsxLang,
    ) -> LintResult {
        let mut result = self.lint_jsx_without_types(source, filename, lang);
        #[cfg(not(target_arch = "wasm32"))]
        super::native_type_aware::plain_module::append_plain_module_type_diagnostics(
            self,
            source,
            filename,
            &mut result,
        );
        self.apply_diagnostic_policy(result.into_public())
    }

    #[cfg(not(target_arch = "wasm32"))]
    pub(crate) fn lint_template_pending(&self, source: &str, filename: &str) -> PendingLintResult {
        let allocator = Allocator::with_capacity((source.len() * 4).max(self.initial_capacity));
        self.lint_template_with_allocator_config(
            &allocator,
            source,
            filename,
            true,
            true,
            TemplateRuleEnv::bare(VueDialect::Vue),
        )
    }

    fn lint_jsx_without_types(
        &self,
        source: &str,
        filename: &str,
        lang: vize_compiler_jsx::JsxLang,
    ) -> PendingLintResult {
        let capacity = (source.len() * 4).max(self.initial_capacity);
        let allocator = Allocator::with_capacity(capacity);

        // Keep the three existing rule partitions and parser-admission phases.
        // Only active original-syntax rules request the immutable source factory.
        let rules = self.registry.rules();
        let mut any_ir = false;
        let mut any_lowered_markup = false;
        let mut retain_syntax = false;
        // Each markup group runs as one shared walk per root, as in SFC.
        let mut ir_rules = Vec::new();
        let mut lowered_rules = Vec::new();
        let legacy_keep_mask: Vec<bool> = rules
            .iter()
            .zip(self.rule_names().iter().copied())
            .enumerate()
            .map(|(rank, (rule, name))| {
                let Some(markup) = rule.as_markup_rule() else {
                    return true;
                };
                let lowering = rule.jsx_needs_lowering();
                let ranked = self
                    .is_rule_enabled(name)
                    .then(|| RankedMarkupRule::new(rank, markup));
                if ranked
                    .as_ref()
                    .is_some_and(RankedMarkupRule::retains_original_jsx_template_phase)
                {
                    return true;
                }
                let (any, group) = if lowering {
                    (&mut any_lowered_markup, &mut lowered_rules)
                } else {
                    (&mut any_ir, &mut ir_rules)
                };
                *any = true;
                if let Some(ranked) = ranked {
                    retain_syntax |= ranked.requires_retained_jsx_syntax();
                    group.push(ranked);
                }
                false
            })
            .collect();
        let any_legacy = legacy_keep_mask.iter().any(|keep| *keep);
        let needs_l2 = any_ir || any_lowered_markup;

        let oxc_allocator = oxc_allocator::Allocator::default();
        let parsed = profile!(
            "patina.jsx.parse",
            vize_compiler_jsx::parse_module(&oxc_allocator, source, lang)
        );
        let mut result: PendingLintResult =
            Self::jsx_diagnostics_lint_result(filename, &parsed.diagnostics).into();

        if needs_l2 || any_legacy {
            let lowered = profile!(
                "patina.jsx.lower",
                jsx_lowering::lower(&allocator, &oxc_allocator, source, lang, retain_syntax)
            );
            let analysis = (any_ir && self.jsx_ir_needs_analysis()).then_some(lowered.analysis());
            // Lowering diagnostics are a superset of the parse. Merge them only
            // when this lane lowered before P4-7b (a list-shaped markup rule or
            // a legacy rule). An element-shaped rule now lowers only to build
            // the L2 view; its parse diagnostics stay the OXC set.
            if any_lowered_markup || any_legacy {
                let mut lower_diags =
                    Self::jsx_diagnostics_lint_result(filename, lowered.diagnostics());
                Self::dedupe_against(&mut lower_diags, &result);
                result = Self::merge_pending_results(result, lower_diags);
            }

            for lowered_root in lowered.roots() {
                let markup = lowered_root.markup();
                for (rules, analysis) in [(&ir_rules, analysis), (&lowered_rules, None)] {
                    if rules.is_empty() {
                        continue;
                    }
                    let rules = MarkupRules::new(rules);
                    let markup_result = match &markup {
                        Some(markup) => self
                            .lint_markup_l2(&allocator, source, filename, markup, analysis, rules),
                        // The P2-16 projection refused this root (an unsupported
                        // element, a comment, a compound expression). Keep the
                        // lowered Relief document so the rule still runs.
                        None => self.lint_markup_root(
                            &allocator,
                            source,
                            filename,
                            &lowered_root.root,
                            analysis,
                            rules,
                        ),
                    };
                    result = Self::merge_pending_results(result, markup_result);
                }
                if any_legacy {
                    let legacy = self.lint_jsx_fallback_root(
                        &allocator,
                        source,
                        filename,
                        &lowered_root.root,
                        &legacy_keep_mask,
                    );
                    result = Self::merge_pending_results(result, legacy);
                }
            }
        }

        self.lint_jsx_script(source, filename, &mut result);
        result
    }

    /// Lint a Vue template with a provided allocator (for reuse).
    pub fn lint_template_with_allocator(
        &self,
        allocator: &Allocator,
        source: &str,
        filename: &str,
    ) -> LintResult {
        let result = self.lint_template_with_allocator_config(
            allocator,
            source,
            filename,
            true,
            true,
            TemplateRuleEnv::bare(VueDialect::Vue),
        );
        self.apply_diagnostic_policy(result.into_public())
    }

    fn lint_template_with_allocator_config(
        &self,
        allocator: &Allocator,
        source: &str,
        filename: &str,
        report_parse_errors: bool,
        gate_semantic_on_fatal_parse: bool,
        env: TemplateRuleEnv<'_>,
    ) -> PendingLintResult {
        let mut l2 = profile!(
            "patina.template.l1_parse_lower",
            vize_linter_rule::markup::LintInput::lower_for(allocator, source, env.document_kind)
        );
        l2.build_compatibility_view();
        let has_fatal_parse_errors = self.has_fatal_template_parse_errors(&l2);

        let mut parse_result = self.l1_template_parse_lint_result(filename, source, &l2);
        self.append_compatibility_template_parse_diagnostics(&mut parse_result, source, &l2);
        let lint_result = l2.lint_template().with_compatibility_root(|root| {
            self.lint_template_root(
                template::TemplateExecution {
                    allocator,
                    source,
                    filename,
                    root,
                    l2: &l2,
                    env,
                },
                if gate_semantic_on_fatal_parse && has_fatal_parse_errors {
                    TemplateAnalysis::Disabled
                } else {
                    TemplateAnalysis::Lazy
                },
            )
        });

        if report_parse_errors {
            Self::merge_pending_results(parse_result, lint_result)
        } else {
            lint_result
        }
    }

    /// Lint multiple files and aggregate results.
    pub fn lint_files(&self, files: &[(String, String)]) -> (Vec<LintResult>, LintSummary) {
        let mut results = Vec::with_capacity(files.len());
        let mut summary = LintSummary::default();

        // Reuse allocator across files for better memory efficiency
        let mut allocator = Allocator::with_capacity(self.initial_capacity);

        for (filename, source) in files {
            let result = self.lint_template_with_allocator(&allocator, source, filename);
            summary.error_count += result.error_count;
            summary.warning_count += result.warning_count;
            results.push(result);

            // Reset allocator for next file
            allocator.reset();
        }

        summary.file_count = files.len();
        (results, summary)
    }
}
