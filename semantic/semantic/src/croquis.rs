//! Croquis model for Vue SFC semantics.
//!
//! This module provides the `Croquis` struct that aggregates all
//! semantic facts drawn from a Vue SFC. It serves as the bridge between
//! the parser and downstream consumers (linter, transformer, codegen).
//!
//! ## Architecture
//!
//! ```text
//! vize_armature (Parse)
//!        |
//!   vize_relief (AST)
//!        |
//!  vize_croquis (Semantic Analysis)
//!        |
//!   Croquis  <--  This module
//!        |
//!  +-----+-----+
//!  |           |
//! patina    atelier
//! (lint)    (transform)
//! ```
//!
//! ## Submodules
//!
//! - [`bindings`] - Binding metadata, undefined refs, exports
//! - [`template`] - Template info, expressions, component usage
//! - [`model`]    - `Croquis` query methods and statistics
//! - [`vir`]      - VIR text format output

pub mod alpha;
mod bindings;
mod debug;
mod merge;
mod model;
mod options_descriptor;
mod snapshot;
#[cfg(test)]
mod snapshot_options_tests;
#[cfg(test)]
mod snapshot_tests;
mod summary;
#[cfg(test)]
mod summary_core_tests;
#[cfg(test)]
mod summary_template_tests;
mod template;
mod template_components;
mod template_reads;
mod vir;

// Re-export all public croquis data types from their focused modules.
pub use bindings::{
    BindingMetadata, COMPILER_MACRO_NAMES, ComponentShape, ImportStatementInfo, InvalidExport,
    InvalidExportKind, ReExportForward, ReExportInfo, TypeExport, TypeExportKind, UndefinedRef,
    UnusedTemplateVar, UnusedVarContext,
};
pub use model::{AnalysisStats, CroquisStats};
pub use options_descriptor::{
    OptionGroup, OptionKey, OptionMember, OptionsDescriptor,
    normalize_options_template_binding_name,
};
pub use snapshot::{
    CroquisSemanticSnapshot, SemanticBindingSnapshot, SemanticComponentUsageSnapshot,
    SemanticEventListenerSnapshot, SemanticInjectSnapshot, SemanticPassedPropSnapshot,
    SemanticProvideSnapshot, SemanticReactiveSourceSnapshot, SemanticReactivityLossSnapshot,
    SemanticScopeBindingSnapshot, SemanticScopeSnapshot, SemanticSlotUsageSnapshot,
    SemanticSourceRange, SemanticTemplateExpressionSnapshot,
};
pub use summary::CroquisSemanticSummary;
pub use template::{
    ComponentRegistration, ComponentUsage, ElementIdInfo, ElementIdKind, EventListener,
    NuxtPageLayout, NuxtTemplateRenderFacts, PassedProp, SlotUsage, SpreadProp, TemplateExpression,
    TemplateExpressionKind, TemplateInfo,
};
pub use template_components::TemplateComponentRegistrations;
pub use template_reads::TemplateBindingReads;

use crate::hoist::HoistTracker;
use crate::macros::MacroTracker;
use crate::provide::ProvideInjectTracker;
use crate::race::RaceConditionTracker;
use crate::reactivity::ReactivityTracker;
use crate::setup_context::SetupContextTracker;
use crate::types::TypeResolver;
use crate::{ScopeChain, SymbolTable};
use vize_carton::{CompactString, FxHashMap, FxHashSet};

/// Complete semantic croquis for a Vue SFC.
///
/// This struct aggregates all drawn semantic facts and provides a unified
/// interface for downstream consumers (linter, transformer).
#[derive(Default)]
pub struct Croquis {
    /// Original script Program domains: 0 absent, 1 single, 2 multiple/refused.
    /// Counts actual source inputs even when private capture is not demanded.
    #[doc(hidden)]
    pub(crate) source_program_count: u8,
    /// Private cross-file provenance from one original script Program; not a DTO field.
    #[doc(hidden)]
    pub(crate) value_binding_origins: Option<Box<crate::script_parser::ValueBindingOrigins>>,

    /// Demand-only lexical initializer metadata, excluded from semantic DTOs.
    pub(crate) binding_initializers:
        Option<Box<FxHashMap<CompactString, crate::facts::BindingInitializerFact>>>,

    /// Scope chain for template expressions
    pub scopes: ScopeChain,

    /// Symbol table for script bindings
    pub symbols: SymbolTable,

    /// Compiler macro information (defineProps, defineEmits, etc.)
    pub macros: MacroTracker,

    /// Reactivity tracking (ref, reactive, computed)
    pub reactivity: ReactivityTracker,

    /// Race-condition risk tracking for async reactive writes
    pub race_conditions: RaceConditionTracker,

    /// Provide/Inject tracking
    pub provide_inject: ProvideInjectTracker,

    /// Setup context violation tracking (CSRP/memory leaks)
    pub setup_context: SetupContextTracker,

    /// TypeScript type resolution
    pub types: TypeResolver,

    /// Hoisting analysis for template optimization
    pub hoists: HoistTracker,

    /// Script binding metadata (for template access)
    pub bindings: BindingMetadata,

    /// API shape of the component's default export.
    ///
    /// `ClassApi` when the default export is a class (vue-class-component /
    /// vue-property-decorator); `Unspecified` otherwise.
    pub component_shape: ComponentShape,

    /// Closed original-script proof for Nuxt render exclusivity.
    /// `None` and `Some(false)` are unknown; this fact is not projected in DTOs.
    pub nuxt_static_render_script: Option<bool>,

    /// Literal `definePageMeta({ layout })` selection from the setup AST walk.
    /// `None` preserves the existing default-layout fallback. This private
    /// render fact is not projected in DTOs or semantic fingerprints.
    pub nuxt_page_layout: Option<NuxtPageLayout>,

    /// Nuxt invocation evidence; absent or non-admitted facts remain unknown.
    /// Excluded from DTOs, semantic summaries, and cache fingerprints.
    pub nuxt_render_template: Option<NuxtTemplateRenderFacts>,

    /// Template-level metadata (root count, $attrs usage, etc.)
    pub template_info: TemplateInfo,

    /// Components used in template (names only, for quick lookup)
    pub used_components: FxHashSet<CompactString>,

    /// Components registered through Options API `components`.
    pub component_registrations: Vec<ComponentRegistration>,

    /// Authored registration names for template casing, without resolving
    /// component values, spreads, or aliases. Collected in the script walk.
    pub template_component_registrations: TemplateComponentRegistrations,

    /// Detailed component usage information (props, events, slots)
    pub component_usages: Vec<ComponentUsage>,

    /// Directives used in template
    pub used_directives: FxHashSet<CompactString>,

    /// Variables referenced in template but not defined
    pub undefined_refs: Vec<UndefinedRef>,

    /// Unused bindings (defined but not referenced in template)
    pub unused_bindings: Vec<CompactString>,

    /// Setup bindings initialized by `useTemplateRef(key)`. The key wires the
    /// template ref, so a `ref` attribute spelling the binding's name is not a
    /// read of it.
    pub(crate) template_ref_handles: FxHashSet<CompactString>,

    /// Type exports from script setup (hoisted to module level)
    pub type_exports: Vec<TypeExport>,

    /// Invalid non-type exports in script setup
    pub invalid_exports: Vec<InvalidExport>,

    /// Template expressions for type checking (interpolations, v-bind, etc.)
    pub template_expressions: Vec<TemplateExpression>,
    /// Root identifier reads from the complete template-expression walk.
    ///
    /// `None` means that the analysis mode did not demand expression reads, so
    /// consumers must retain their existing fallback. This optimization fact
    /// is excluded from semantic snapshots and serialized Croquis surfaces.
    /// The expression-keyed cache is moved here when the drawer is consumed, so
    /// analysis does not clone identifiers or build a second collection.
    /// Consumers flatten and deduplicate the cached values at their existing set
    /// boundary.
    #[doc(hidden)]
    pub template_expression_reads: Option<FxHashMap<CompactString, Vec<CompactString>>>,
    /// Structural and pattern syntax diagnostics, in template-relative bytes.
    pub pattern_diagnostics: Vec<crate::patterns::PatternDiagnostic>,

    /// Element IDs found in template (for cross-file uniqueness checking)
    pub element_ids: Vec<ElementIdInfo>,

    /// Import statement spans in script content
    pub import_statements: Vec<ImportStatementInfo>,

    /// Re-export statement spans (`export { ... } from "..."`) in script content
    pub re_exports: Vec<ReExportInfo>,
    /// Names re-exported from another module, for cross-file identity.
    pub re_export_forwards: Vec<ReExportForward>,

    /// Definition spans for bindings (name -> (start, end) offset in script)
    /// Used for Go-to-Definition support.
    pub binding_spans: FxHashMap<CompactString, (u32, u32)>,

    /// Authoritative Options API options-object descriptor, when the script
    /// resolves to an Options API component.
    ///
    /// Spans are relative to the script content the component was parsed from;
    /// add the script block's offset before reporting.
    ///
    /// `pub` to match the rest of the struct: every other field on `Croquis`
    /// is `pub`, so a private field here would break struct-literal
    /// construction (`cargo-semver-checks`'s
    /// `constructible_struct_adds_private_field` lint).
    pub options_descriptor: Option<OptionsDescriptor>,
}

#[cfg(test)]
mod tests {
    use super::{BindingMetadata, Croquis};
    use crate::BindingType;

    #[test]
    fn test_binding_metadata() {
        let mut meta = BindingMetadata::script_setup();
        meta.add("count", BindingType::SetupRef);
        meta.add("state", BindingType::SetupReactiveConst);
        meta.add("msg", BindingType::Props);

        assert!(meta.is_script_setup);
        assert!(meta.is_ref("count"));
        assert!(!meta.is_ref("state"));
        assert!(meta.is_prop("msg"));
    }

    #[test]
    fn test_analysis_summary() {
        let mut summary = Croquis::new();
        summary.bindings.add("foo", BindingType::SetupRef);

        assert!(summary.is_defined("foo"));
        assert!(!summary.is_defined("bar"));
        assert_eq!(summary.get_binding_type("foo"), Some(BindingType::SetupRef));
    }
}
