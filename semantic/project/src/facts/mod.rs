//! The cross-file rules' declared fact demands (Davinci P4-3).
//!
//! Every cross-file rule that reads a Croquis fact group names its demand
//! here as const data, so the debug detector (TS-35) refuses any read
//! outside it and the demand set of the whole lane reads in one place.

mod render_tree;
#[cfg(test)]
mod render_tree_tests;

use vize_semantic::facts::{Analysis, AnalysisConsumer, Bindings, Demand};
use vize_shared_lib::analysis::{AnalysisManager, AnalysisRegistry};

pub use render_tree::{
    RenderEdgeKey, RenderSite, RenderTree, component_usage_targets, imported_render_target,
};
pub(crate) use render_tree::{
    has_local_render_binding, imported_render_target_at, resolve_module, template_usage_is_shadowed,
};

use crate::registry::ModuleRegistry;

/// `cross-file/error-boundary`: script bindings (`onErrorCaptured`).
pub struct ErrorBoundaryRule;

impl AnalysisConsumer for ErrorBoundaryRule {
    const NAME: &'static str = "cross-file/error-boundary";
    const DEMAND: Demand = Demand::NONE.with(Bindings::ID);
}

/// `cross-file/component-resolution`: script bindings that register a
/// template component locally.
pub struct ComponentResolutionRule;

impl AnalysisConsumer for ComponentResolutionRule {
    const NAME: &'static str = "cross-file/component-resolution";
    const DEMAND: Demand = Demand::NONE.with(Bindings::ID);
}

/// The edge builder reads the project render tree.
pub struct RenderTreeReader;

impl AnalysisConsumer for RenderTreeReader {
    const NAME: &'static str = "cross-file/render-tree";
    const DEMAND: Demand = Demand::NONE.with(RenderTree::ID);
}

/// Every project-level fact group.
pub const PROJECT_FACTS: AnalysisRegistry<ModuleRegistry> =
    AnalysisRegistry::new(&[vize_shared_lib::analysis::ProducerEntry::of::<RenderTree>()]);

/// Facts computed over one module registry.
pub struct ProjectFacts<'a> {
    registry: &'a ModuleRegistry,
    manager: AnalysisManager<'static, ModuleRegistry>,
}

impl<'a> ProjectFacts<'a> {
    pub fn new(registry: &'a ModuleRegistry) -> Self {
        Self {
            registry,
            manager: AnalysisManager::new(&PROJECT_FACTS),
        }
    }

    /// Compute `C`'s demand and return `C`'s view. A demand on an
    /// unregistered group computes nothing for it; `AnalysisView::get` then
    /// reports that group as not computed.
    pub fn prepare<C: AnalysisConsumer>(&mut self) -> vize_shared_lib::analysis::AnalysisView<'_> {
        // `prepare` returns exactly `view::<C>()` on success.
        let _ = self.manager.prepare::<C>(self.registry);
        self.manager.view::<C>()
    }
}

#[cfg(test)]
mod async_component_ancestry_tests;

#[cfg(test)]
mod template_shadow_tests;

#[cfg(feature = "setup-render-products")]
pub use render_tree::setup::{SetupRenderInput, SetupRenderProducts, SetupRenderRefusal};
