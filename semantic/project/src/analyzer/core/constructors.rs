use super::CrossFileAnalyzer;
use crate::analyzer::types::{CrossFileOptions, NuxtRenderDirs};
use crate::graph::DependencyGraph;
use crate::registry::ModuleRegistry;
use std::path::Path;
use vize_semantic::AnalyzerOptions;

impl CrossFileAnalyzer {
    /// Create a new cross-file analyzer.
    pub fn new(options: CrossFileOptions) -> Self {
        Self {
            options,
            ssr_enabled: true,
            nuxt_dirs: None,
            nuxt_scope_once: false,
            registry: ModuleRegistry::new(),
            graph: DependencyGraph::new(),
            nuxt_page_outlets: Default::default(),
            effect_graph_summaries: Default::default(),
            template_complexity: Default::default(),
            single_file_options: AnalyzerOptions::full(),
        }
    }

    /// Create with a project root directory.
    pub fn with_project_root(options: CrossFileOptions, root: impl AsRef<Path>) -> Self {
        Self {
            options,
            ssr_enabled: true,
            nuxt_dirs: None,
            nuxt_scope_once: false,
            registry: ModuleRegistry::with_project_root(root.as_ref()),
            graph: DependencyGraph::new(),
            nuxt_page_outlets: Default::default(),
            effect_graph_summaries: Default::default(),
            template_complexity: Default::default(),
            single_file_options: AnalyzerOptions::full(),
        }
    }

    /// Set the host project's SSR capability without changing enabled rule groups.
    /// Unknown projects must retain the default `true`.
    #[doc(hidden)]
    pub fn set_ssr_enabled(&mut self, enabled: bool) {
        self.ssr_enabled = enabled;
    }

    /// Use the host's Nuxt directories for framework render edges.
    #[doc(hidden)]
    pub fn set_nuxt_render_dirs(&mut self, dirs: Option<NuxtRenderDirs>) {
        self.nuxt_scope_once = false;
        self.nuxt_page_outlets.clear();
        self.nuxt_dirs = dirs;
    }

    /// Admit one ID-analysis invocation after the host has authenticated its
    /// actual runtime, config inputs, and complete original source inventory.
    /// Unknown or failed qualification must pass false. Analysis consumes the
    /// witness; mutations invalidate it before the next invocation.
    #[doc(hidden)]
    pub fn admit_nuxt_render_scope_once(&mut self, proven: bool) {
        self.nuxt_scope_once = proven;
    }

    /// Set single-file analyzer options.
    pub fn set_single_file_options(&mut self, options: AnalyzerOptions) {
        self.single_file_options = options;
    }
}
