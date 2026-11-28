//! Cross-file semantic analysis for Vue projects.
//!
//! ## Stability
//!
//! **Experimental.** Public APIs may change or disappear in any release. See the
//! [Rust crate support tiers](https://github.com/ubugeeei-prod/vize/blob/main/docs/content/stability.md#rust-crate-support-tiers).
//!
//! This module provides cross-file analysis capabilities that track relationships
//! between Vue components across multiple files. These analyses are **opt-in** due
//! to their performance overhead.
//!
//! ## Features
//!
//! - **Dependency Graph**: Track import/export relationships between files
//! - **Module Registry**: Cache analyzed file results for incremental updates
//! - **Cross-File Rules**:
//!   - Fallthrough Attributes: Detect unused `$attrs` and `inheritAttrs` issues
//!   - Component Emits: Track emit call flows across component boundaries
//!   - Event Bubbling: Analyze event propagation through component trees
//!   - Provide/Inject: Match provide() calls with inject() consumers
//!   - Unique Element IDs: Detect duplicate ID attributes across components
//!   - Server/Client Boundaries: Identify SSR hydration boundary issues
//!   - Error/Suspense Boundaries: Track error and async handling scopes
//!
//! ## Usage
//!
//! ```ignore
//! use vize_croquis_cf::{CrossFileAnalyzer, CrossFileOptions};
//!
//! // Create analyzer with opt-in features
//! let options = CrossFileOptions::default()
//!     .with_provide_inject(true)
//!     .with_fallthrough_attrs(true);
//!
//! let mut analyzer = CrossFileAnalyzer::new(options);
//!
//! // Add extracted JS/TS script modules. Parse full SFC containers first.
//! analyzer.add_file("src/components/Parent.vue", parent_script_setup);
//! analyzer.add_file("src/components/Child.vue", child_script_setup);
//!
//! // Run cross-file analysis
//! let result = analyzer.analyze();
//! ```
//!
//! ## Performance Considerations
//!
//! Cross-file analysis has higher overhead than single-file analysis:
//! - Maintains a module registry with file caching
//! - Builds and traverses dependency graphs
//! - May require multiple passes over component trees
//!
//! Enable only the rules you need to minimize overhead.

mod analyzer;
mod diagnostics;
pub mod facts;
mod graph;
use vize_croquis::js_str;
mod module_paths;
pub mod providers;
mod registry;
mod suppression;

// Rule implementations. Public cross-file analyzer API names stay unchanged,
// while the private implementation grouping uses rule terminology.
pub(crate) mod rules;

// Re-exports
pub use analyzer::{
    CrossFileAnalyzer, CrossFileOptions, CrossFileResult, CrossFileStats, NuxtRenderDirs,
};
pub use diagnostics::{
    CrossFileDiagnostic, CrossFileDiagnosticKind, DiagnosticSeverity, DiagnosticSource,
};
pub use graph::{DependencyEdge, DependencyGraph, ModuleNode};
pub use registry::{FileId, ModuleEntry, ModuleRegistry};
pub use suppression::{SuppressionDirective, SuppressionError, SuppressionMap};

/// Build normalized logical candidates for a local import without consulting
/// the host filesystem. Callers may use this to admit source modules before
/// rebuilding the dependency graph.
pub fn logical_import_candidates(
    specifier: &str,
    from_dir: Option<&std::path::Path>,
) -> Vec<std::path::PathBuf> {
    module_paths::import_candidates(specifier, from_dir)
}

// Re-export rule result types
pub use rules::{
    BoundaryInfo, BoundaryKind, ComplexityBand, ComplexityContributor, ComplexityDimension,
    ComplexityDimensionBreakdown, ComplexityDimensionScores, ComplexityHotspot, ComplexityInput,
    ComplexityReport, ComponentComplexity, EmitFlow, EventBubble, FallthroughComponentFact,
    FallthroughInfo, FallthroughSummary, FallthroughUsageAttrFact, FallthroughUsageAttrKind,
    FallthroughUsageFact, PropsValidationIssue, PropsValidationIssueKind, ProvideInjectMatch,
    ProvideInjectTreeSummary, ReactivityIssue, ReactivityIssueKind, TEMPLATE_COGNITIVE_WARN_ABOVE,
    TEMPLATE_CYCLOMATIC_WARN_ABOVE, TemplateComplexity, TemplateScores, UniqueIdIssue,
    band_for_score, collect_fallthrough_component_facts, collect_fallthrough_usage_facts,
};
