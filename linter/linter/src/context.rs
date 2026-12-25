//! Arena-backed lint context: traversal, scopes, suppression and diagnostics.
//! Project policy and semantic facts belong to this lint pass.

mod callback_order;
mod compatibility_parses;
mod directives;
mod eslint_directive;
mod eslint_vue_aliases;
mod facts;
mod helpers;
mod macro_facts;
mod project_directives;
mod reporting;
mod sfc_directives;
mod state;
mod template_directives;

pub(crate) use callback_order::CallbackSite;
pub(crate) use compatibility_parses::RetainedVFor;
pub use project_directives::ProjectLintDirectives;
pub(crate) use reporting::{ScriptSuppression, SfcSuppression, offset_diagnostic};
pub(crate) use state::TemplateScope;
pub use state::{DisabledRange, ElementContext, SsrMode};
pub(crate) use template_directives::TemplateCommentDirectives;

use crate::diagnostic::{HelpLevel, LintDiagnostic, Severity};
use std::{borrow::Cow, cell::OnceCell};
use vize_carton::i18n::{Locale, t, t_fmt};
use vize_compiler_sfc::SfcDescriptor;
use vize_semantic::Croquis;
use vize_shared_lib::{
    Allocator, CompactString, FxHashMap, FxHashSet, dialect::VueDialect,
    directive::DirectiveSeverity,
};
use vize_shared_lib::{SmallVec, String};

pub(crate) use eslint_directive::SuppressionSource;
use eslint_directive::{ExactSuppressionState, InlineSuppressionState};
use sfc_directives::SfcDirectiveState;

/// Container semantics for template rules that differ between Vue and HTML.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub(crate) enum TemplateDocumentKind {
    /// A Vue template, including the template block of an SFC.
    #[default]
    VueTemplate,
    /// A complete standalone HTML document.
    StandaloneHtml,
}

/// Lint context provides utilities for rules during execution.
///
/// Uses arena allocation for efficient memory management during lint traversal.
pub struct LintContext<'a> {
    /// Arena allocator for this lint session.
    allocator: &'a Allocator,
    /// Source code being linted.
    pub source: &'a str,
    /// Byte offset of `source` within the containing SFC.
    source_offset: u32,
    /// Filename for diagnostics.
    pub filename: &'a str,
    /// Locale for i18n (default: English).
    locale: Locale,
    /// Collected diagnostics (pre-allocated capacity).
    pub(crate) diagnostics: Vec<LintDiagnostic>,
    /// Explicit operational emission ordinals, before any owned permutation.
    operational_emissions: Vec<usize>,
    /// Optional internal editor ordering; ordinary linting keeps its raw stream.
    callback_order: Option<Box<callback_order::CallbackOrder>>,
    /// Current rule name (set by visitor before calling rule methods).
    pub current_rule: &'static str,
    /// Parent element stack and current static inertness for aria-hidden checks.
    pub(crate) element_stack: SmallVec<[ElementContext; 8]>,
    pub(crate) aria_hidden_inert: bool,
    /// Variables in current template scope, counted so a nested slot or
    /// `v-for` binding cannot remove an outer binding with the same name.
    pub(crate) scope_variables: FxHashMap<CompactString, u32>,
    /// Open `v-for` and `v-slot` scopes, for rules with `RuleHooks::SCOPES`.
    pub(crate) template_scopes: Vec<state::TemplateScope>,
    /// Cached error count for fast access.
    pub(crate) error_count: usize,
    /// Cached warning count for fast access.
    pub(crate) warning_count: usize,
    /// Compatibility-only syntax that L2 cannot yet expose through `ExprRef`.
    compatibility_parses: compatibility_parses::CompatibilityParses<'a>,
    /// Disabled ranges for all rules.
    disabled_all: Vec<DisabledRange>,
    /// Disabled ranges per rule name.
    disabled_rules: FxHashMap<CompactString, Vec<DisabledRange>>,
    /// Exact authored node suppressions and their final diagnostic usage.
    exact_suppressions: ExactSuppressionState,
    /// Complete SFC lanes apply exact-node suppressions after every producer joins.
    defer_exact_suppressions: bool,
    /// ESLint/Oxlint comments, ordered so named enables can override disable-all.
    inline_suppressions: InlineSuppressionState,
    /// When set, recorded inline comments do not suppress diagnostics.
    no_inline_config: bool,
    /// Late template capabilities that actually ran in this context.
    executed_template_rules: Vec<&'static str>,
    /// Line offsets, built only when a diagnostic or directive needs a line.
    line_offsets: OnceCell<Vec<u32>>,
    /// Optional set of enabled rule names (if None, all rules are enabled).
    enabled_rules: Option<Cow<'a, FxHashSet<String>>>,
    /// Rule names disabled by host configuration.
    config_disabled_rules: Cow<'a, FxHashSet<String>>,
    /// Rule severities overridden by host configuration.
    config_rule_severities: Cow<'a, FxHashMap<String, Severity>>,
    /// Optional semantic analysis from croquis.
    pub(crate) analysis: Option<&'a Croquis>,
    custom_elements: Option<&'a vize_ast::options::CustomElementMatcher>,
    /// Original Art script facts, separate from each fragment's template facts.
    pub(crate) art_script_analysis: Option<&'a Croquis>,
    /// One lazy fact manager per drawn artifact for this lint pass.
    facts: Option<vize_semantic::facts::CroquisFacts<'a>>,
    /// Template surface and lazily resolved macro types.
    macro_facts: macro_facts::MacroFacts<'a>,
    /// Optional parsed SFC descriptor shared by SFC-level rules.
    sfc_descriptor: Option<&'a SfcDescriptor<'a>>,
    /// The descriptor's script blocks, each parsed once for every rule.
    sfc_scripts: Option<&'a dyn crate::linter::sfc_scripts::ScriptParses>,
    /// Rules that should ignore semantic analysis for this lint pass.
    analysis_excluded_rules: Option<&'static [&'static str]>,
    /// SSR mode for linting.
    ssr_mode: SsrMode,
    /// Vue dialect of the document being linted (gates dialect-specific rules).
    dialect: VueDialect,
    /// Container semantics for rules whose advice is unsafe in plain HTML.
    document_kind: TemplateDocumentKind,
    /// Owner-bound Davinci meaning for an admitted standalone petite document.
    petite_document: Option<&'a vize_ir_l2::dialect::petite::PetiteDocument<'a, 'a>>,
    /// Help display level.
    pub(crate) help_level: HelpLevel,
    /// Lines where `@vize:expected` expects an error on the next line.
    expected_error_lines: FxHashSet<u32>,
    /// Severity overrides from `@vize:level(...)` keyed by next-line number.
    severity_overrides: FxHashMap<u32, DirectiveSeverity>,
    /// Directive state whose line numbers address the complete SFC source.
    sfc_directives: Option<SfcDirectiveState>,
    /// Whether SFC directives were inspected for an absolute-range report.
    sfc_directives_scanned: bool,
}

impl<'a> LintContext<'a> {
    /// Most lint results stay within one allocation at this size.
    const INITIAL_DIAGNOSTICS_CAPACITY: usize = 16;

    /// Create a new lint context with arena allocator.
    #[inline]
    pub fn new(allocator: &'a Allocator, source: &'a str, filename: &'a str) -> Self {
        Self::with_locale(allocator, source, filename, Locale::default())
    }

    /// Create a new lint context with specified locale.
    #[inline]
    pub fn with_locale(
        allocator: &'a Allocator,
        source: &'a str,
        filename: &'a str,
        locale: Locale,
    ) -> Self {
        let mut ctx = Self {
            allocator,
            source,
            source_offset: 0,
            filename,
            locale,
            diagnostics: Vec::with_capacity(Self::INITIAL_DIAGNOSTICS_CAPACITY),
            operational_emissions: Vec::new(),
            callback_order: None,
            current_rule: "",
            element_stack: SmallVec::new(),
            aria_hidden_inert: false,
            scope_variables: FxHashMap::default(),
            template_scopes: Vec::new(),
            error_count: 0,
            warning_count: 0,
            compatibility_parses: compatibility_parses::CompatibilityParses::default(),
            disabled_all: Vec::new(),
            disabled_rules: FxHashMap::default(),
            exact_suppressions: ExactSuppressionState::default(),
            defer_exact_suppressions: false,
            inline_suppressions: InlineSuppressionState::default(),
            no_inline_config: false,
            executed_template_rules: Vec::new(),
            line_offsets: OnceCell::new(),
            enabled_rules: None,
            config_disabled_rules: Cow::Owned(FxHashSet::default()),
            config_rule_severities: Cow::Owned(FxHashMap::default()),
            analysis: None,
            custom_elements: None,
            art_script_analysis: None,
            facts: None,
            sfc_descriptor: None,
            sfc_scripts: None,
            analysis_excluded_rules: None,
            ssr_mode: SsrMode::default(),
            dialect: VueDialect::default(),
            document_kind: TemplateDocumentKind::default(),
            petite_document: None,
            help_level: HelpLevel::default(),
            expected_error_lines: FxHashSet::default(),
            severity_overrides: FxHashMap::default(),
            sfc_directives: None,
            sfc_directives_scanned: false,
            macro_facts: macro_facts::MacroFacts::default(),
        };
        if filename.ends_with(".jsx") || filename.ends_with(".tsx") {
            ctx.prescan_eslint_disable_comments();
        }
        ctx
    }

    /// Create a new lint context with semantic analysis.
    #[inline]
    pub fn with_analysis(
        allocator: &'a Allocator,
        source: &'a str,
        filename: &'a str,
        analysis: &'a Croquis,
    ) -> Self {
        let mut ctx = Self {
            allocator,
            source,
            source_offset: 0,
            filename,
            locale: Locale::default(),
            diagnostics: Vec::with_capacity(Self::INITIAL_DIAGNOSTICS_CAPACITY),
            operational_emissions: Vec::new(),
            callback_order: None,
            current_rule: "",
            element_stack: SmallVec::new(),
            aria_hidden_inert: false,
            scope_variables: FxHashMap::default(),
            template_scopes: Vec::new(),
            error_count: 0,
            warning_count: 0,
            compatibility_parses: compatibility_parses::CompatibilityParses::default(),
            disabled_all: Vec::new(),
            disabled_rules: FxHashMap::default(),
            exact_suppressions: ExactSuppressionState::default(),
            defer_exact_suppressions: false,
            inline_suppressions: InlineSuppressionState::default(),
            no_inline_config: false,
            executed_template_rules: Vec::new(),
            line_offsets: OnceCell::new(),
            enabled_rules: None,
            config_disabled_rules: Cow::Owned(FxHashSet::default()),
            config_rule_severities: Cow::Owned(FxHashMap::default()),
            analysis: Some(analysis),
            custom_elements: None,
            art_script_analysis: None,
            facts: Some(vize_semantic::facts::CroquisFacts::new(analysis)),
            sfc_descriptor: None,
            sfc_scripts: None,
            analysis_excluded_rules: None,
            ssr_mode: SsrMode::default(),
            dialect: VueDialect::default(),
            document_kind: TemplateDocumentKind::default(),
            petite_document: None,
            help_level: HelpLevel::default(),
            expected_error_lines: FxHashSet::default(),
            severity_overrides: FxHashMap::default(),
            sfc_directives: None,
            sfc_directives_scanned: false,
            macro_facts: macro_facts::MacroFacts::default(),
        };
        if filename.ends_with(".jsx") || filename.ends_with(".tsx") {
            ctx.prescan_eslint_disable_comments();
        }
        ctx
    }

    /// Set parsed SFC descriptor shared by SFC-level rules.
    #[inline]
    pub fn set_sfc_descriptor(&mut self, descriptor: &'a SfcDescriptor<'a>) {
        self.sfc_descriptor = Some(descriptor);
    }

    /// Get parsed SFC descriptor if one was prepared by the engine.
    #[inline]
    pub fn sfc_descriptor(&self) -> Option<&SfcDescriptor<'a>> {
        self.sfc_descriptor
    }

    /// Share the descriptor's script parses with SFC-level rules.
    pub(crate) fn set_sfc_scripts(
        &mut self,
        scripts: &'a dyn crate::linter::sfc_scripts::ScriptParses,
    ) {
        self.sfc_scripts = Some(scripts);
    }

    /// The descriptor's script parses, when the engine prepared them.
    pub(crate) fn sfc_scripts(&self) -> Option<&'a dyn crate::linter::sfc_scripts::ScriptParses> {
        self.sfc_scripts
    }

    /// The block semantic pass the engine shares for `program`, if any.
    pub(crate) fn script_semantic_of(
        &self,
        program: &oxc_ast::ast::Program<'_>,
    ) -> Option<&'a oxc_semantic::SemanticBuilderReturn<'a>> {
        self.sfc_scripts?.semantic_of(program)
    }

    /// Set SSR mode.
    #[inline]
    pub fn set_ssr_mode(&mut self, mode: SsrMode) {
        self.ssr_mode = mode;
    }

    /// Get SSR mode.
    #[inline]
    pub fn ssr_mode(&self) -> SsrMode {
        self.ssr_mode
    }

    /// Check if SSR mode is enabled.
    #[inline]
    pub fn is_ssr_enabled(&self) -> bool {
        self.ssr_mode == SsrMode::Enabled
    }

    /// Set the Vue dialect of the document being linted.
    #[inline]
    pub fn set_dialect(&mut self, dialect: VueDialect) {
        self.dialect = dialect;
    }

    /// Get the Vue dialect of the document being linted.
    #[inline]
    pub fn dialect(&self) -> VueDialect {
        self.dialect
    }

    /// Set the container semantics for template rules.
    #[inline]
    pub(crate) fn set_document_kind(&mut self, kind: TemplateDocumentKind) {
        self.document_kind = kind;
    }

    /// Whether this context owns a complete standalone HTML document.
    #[inline]
    pub(crate) fn is_standalone_html_document(&self) -> bool {
        self.document_kind == TemplateDocumentKind::StandaloneHtml
    }

    /// Whether the linted file writes its elements in JSX syntax (`.jsx`,
    /// `.tsx`, `.tsrx`). An attribute there is JavaScript, so a rule about
    /// template attribute text has nothing to check.
    #[inline]
    pub(crate) fn is_jsx_file(&self) -> bool {
        [".jsx", ".tsx", ".tsrx"]
            .iter()
            .any(|extension| self.filename.ends_with(extension))
    }

    /// Check if the document being linted uses the petite-vue dialect.
    #[inline]
    pub fn is_petite_vue(&self) -> bool {
        self.dialect.is_petite_vue()
    }

    /// Attach the completed Davinci petite-vue view for this standalone document.
    #[inline]
    pub(crate) fn set_petite_document(
        &mut self,
        document: Option<&'a vize_ir_l2::dialect::petite::PetiteDocument<'a, 'a>>,
    ) {
        self.petite_document = document;
    }

    /// Find the Davinci meaning that owns one legacy traversal callback.
    pub(crate) fn petite_directive(
        &self,
        kind: vize_ir_l2::dialect::petite::PetiteDirectiveKind,
        span: vize_shared_lib::Span,
    ) -> Option<&vize_ir_l2::dialect::petite::PetiteDirective<'a>> {
        self.petite_document?.directive_at(kind, span)
    }

    /// Set help display level.
    #[inline]
    pub fn set_help_level(&mut self, level: HelpLevel) {
        self.help_level = level;
    }

    /// Get help display level.
    #[inline]
    pub fn help_level(&self) -> HelpLevel {
        self.help_level
    }

    /// Set enabled rules filter.
    ///
    /// If set to Some, only rules in the set will report diagnostics.
    /// If set to None (default), all rules are enabled.
    #[inline]
    pub fn set_enabled_rules(&mut self, enabled: Option<FxHashSet<String>>) {
        self.enabled_rules = enabled.map(Cow::Owned);
    }

    /// Set globally disabled rules from host configuration.
    #[inline]
    pub fn set_config_disabled_rules(&mut self, disabled: FxHashSet<String>) {
        self.config_disabled_rules = Cow::Owned(disabled);
    }

    /// Set globally configured rule severities from host configuration.
    #[inline]
    pub fn set_config_rule_severities(&mut self, severities: FxHashMap<String, Severity>) {
        self.config_rule_severities = Cow::Owned(severities);
    }

    /// Borrow one linter's immutable rule selection for this short-lived pass.
    #[inline]
    pub(crate) fn set_rule_config(
        &mut self,
        enabled: Option<&'a FxHashSet<String>>,
        disabled: &'a FxHashSet<String>,
        severities: &'a FxHashMap<String, Severity>,
    ) {
        self.enabled_rules = enabled.map(Cow::Borrowed);
        self.config_disabled_rules = Cow::Borrowed(disabled);
        self.config_rule_severities = Cow::Borrowed(severities);
    }

    /// Check if a rule is enabled.
    #[inline]
    pub fn is_rule_enabled(&self, rule_name: &str) -> bool {
        if self.config_disabled_rules.contains(rule_name) {
            return false;
        }
        match &self.enabled_rules {
            Some(set) => set.contains(rule_name),
            None => true,
        }
    }

    /// Get the current locale.
    #[inline]
    pub fn locale(&self) -> Locale {
        self.locale
    }

    /// Translate a message key.
    #[inline]
    pub fn t(&self, key: &str) -> Cow<'static, str> {
        t(self.locale, key)
    }

    /// Translate a message key with variable substitution.
    #[inline]
    pub fn t_fmt(&self, key: &str, vars: &[(&str, &str)]) -> String {
        t_fmt(self.locale, key, vars).into()
    }

    /// Get the allocator.
    #[inline]
    pub fn allocator(&self) -> &'a Allocator {
        self.allocator
    }

    /// Retain a complete compatibility expression once for this lint pass.
    pub(crate) fn compatibility_expression(
        &mut self,
        span: vize_shared_lib::Span,
        source: &str,
    ) -> Option<&'a oxc_ast::ast::Expression<'a>> {
        self.compatibility_parses
            .expression(self.allocator, span, source)
    }

    /// Retain a multi-statement inline handler once for this lint pass.
    pub(crate) fn compatibility_handler(
        &mut self,
        span: vize_shared_lib::Span,
        source: &str,
    ) -> Option<&'a oxc_ast::ast::Program<'a>> {
        self.compatibility_parses
            .handler(self.allocator, span, source)
    }

    /// Retain both halves of a `v-for` value once for this lint pass.
    pub(crate) fn compatibility_v_for(
        &mut self,
        span: vize_shared_lib::Span,
        source: &str,
    ) -> Option<RetainedVFor<'a>> {
        self.compatibility_parses
            .v_for(self.allocator, span, source)
    }

    /// Allocate a string in the arena.
    #[inline]
    pub fn alloc_str(&self, s: &str) -> &'a str {
        self.allocator.alloc_str(s)
    }
}
