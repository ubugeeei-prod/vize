//! Server/client, error and Suspense boundary analysis.
mod client;
mod graph_walk;
use graph_walk::{find_error_sources, find_protected_components, has_ancestor_with_boundary};

use crate::diagnostics::{
    CrossFileDiagnostic, CrossFileDiagnosticKind, DiagnosticSeverity, DiagnosticSource,
};
use crate::facts::ErrorBoundaryRule;
use crate::graph::{DependencyEdge, DependencyGraph};
use crate::registry::{FileId, ModuleRegistry};
use vize_carton::{CompactString, FxHashSet};
use vize_semantic::{
    Croquis, ScopeId, ScopeKind,
    drawer::extract_identifiers_checked,
    facts::{Bindings, BindingsTable, CroquisFacts},
};

/// Kind of boundary.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BoundaryKind {
    /// Server/Client boundary (SSR).
    ServerClient,
    /// Error boundary (onErrorCaptured).
    Error,
    /// Suspense boundary (async components).
    Suspense,
}

/// Information about a boundary.
#[derive(Debug, Clone)]
pub struct BoundaryInfo {
    /// Component that defines the boundary.
    pub file_id: FileId,
    /// Kind of boundary.
    pub kind: BoundaryKind,
    /// Offset in source.
    pub offset: u32,
    /// Components protected by this boundary.
    pub protects: Vec<FileId>,
}

/// Analyze boundaries across the component tree.
pub fn analyze_boundaries(
    registry: &ModuleRegistry,
    graph: &DependencyGraph,
) -> (Vec<BoundaryInfo>, Vec<CrossFileDiagnostic>) {
    analyze_boundaries_in_ssr_mode(registry, graph, true)
}

/// Retain error/Suspense analysis when a host proves the app client-only.
pub(crate) fn analyze_boundaries_in_ssr_mode(
    registry: &ModuleRegistry,
    graph: &DependencyGraph,
    ssr_enabled: bool,
) -> (Vec<BoundaryInfo>, Vec<CrossFileDiagnostic>) {
    let mut boundaries = Vec::new();
    let mut diagnostics = Vec::new();

    let mut error_boundaries: FxHashSet<FileId> = FxHashSet::default();
    let mut suspense_boundaries: FxHashSet<FileId> = FxHashSet::default();
    let mut client_only_apis: Vec<(FileId, CompactString, u32)> = Vec::new();
    let mut async_components: FxHashSet<FileId> = FxHashSet::default();
    let mut components_with_errors: Vec<(FileId, u32)> = Vec::new();

    for entry in registry.vue_components() {
        let analysis = &entry.analysis;

        if has_error_captured(analysis) {
            error_boundaries.insert(entry.id);
            boundaries.push(BoundaryInfo {
                file_id: entry.id,
                kind: BoundaryKind::Error,
                offset: 0,
                protects: Vec::new(),
            });
        }

        if uses_suspense(analysis) {
            suspense_boundaries.insert(entry.id);
            boundaries.push(BoundaryInfo {
                file_id: entry.id,
                kind: BoundaryKind::Suspense,
                offset: 0,
                protects: Vec::new(),
            });
        }

        if analysis.macros.is_async() {
            async_components.insert(entry.id);
        }

        if ssr_enabled {
            // Resolve source-owned function reachability once per component.
            let client_regions = analysis
                .setup_context
                .client_only_browser_ranges(&analysis.scopes, &analysis.template_expressions);
            let browser_usages = find_browser_api_usage(analysis);
            for (api, offset, context, source) in browser_usages {
                if !client::is_client_usage(analysis, offset, source, &client_regions) {
                    client_only_apis.push((entry.id, api.clone(), offset));

                    diagnostics.push(
                        CrossFileDiagnostic::new(
                            CrossFileDiagnosticKind::BrowserApiInSsr {
                                api,
                                context: CompactString::new(context),
                            },
                            DiagnosticSeverity::Warning,
                            entry.id,
                            offset,
                            "Browser API used in potentially SSR context",
                        )
                        .with_primary_source(source)
                        .with_suggestion("Wrap in onMounted() or guard with !import.meta.env.SSR, import.meta.client, or typeof window !== 'undefined'"),
                    );
                }
            }
        }

        // Check for potential errors without boundaries
        let error_sources = find_error_sources(analysis);
        for offset in error_sources {
            components_with_errors.push((entry.id, offset));
        }
    }

    // Check async components for Suspense boundaries
    for async_id in &async_components {
        let has_suspense = has_ancestor_with_boundary(*async_id, &suspense_boundaries, graph);

        if !has_suspense {
            let component_name = registry
                .get(*async_id)
                .and_then(|e| e.component_name.clone())
                .unwrap_or_else(|| CompactString::new("Component"));

            diagnostics.push(
                CrossFileDiagnostic::new(
                    CrossFileDiagnosticKind::AsyncWithoutSuspense { component_name },
                    DiagnosticSeverity::Warning,
                    *async_id,
                    0,
                    "Async component without Suspense boundary",
                )
                .with_suggestion(
                    "Wrap in <Suspense> or use defineAsyncComponent with loading state",
                ),
            );
        }
    }

    // Check error sources for error boundaries
    for (file_id, offset) in &components_with_errors {
        let has_boundary = has_ancestor_with_boundary(*file_id, &error_boundaries, graph);

        if !has_boundary {
            diagnostics.push(
                CrossFileDiagnostic::new(
                    CrossFileDiagnosticKind::UncaughtErrorBoundary,
                    DiagnosticSeverity::Info,
                    *file_id,
                    *offset,
                    "Potential error without error boundary",
                )
                .with_suggestion("Add onErrorCaptured in a parent component"),
            );
        }
    }

    // Update boundary protections
    for boundary in &mut boundaries {
        boundary.protects = find_protected_components(boundary.file_id, graph);
    }

    (boundaries, diagnostics)
}

/// Check if a component has onErrorCaptured.
fn has_error_captured(analysis: &vize_semantic::Croquis) -> bool {
    let mut facts = CroquisFacts::new(analysis);
    let view = facts.prepare::<ErrorBoundaryRule>();
    // Check for onErrorCaptured in bindings or scope
    view.get::<Bindings>()
        .is_ok_and(|bindings| bindings.contains_binding("onErrorCaptured"))
        || analysis.scopes.is_defined("onErrorCaptured")
        || analysis
            .template_expressions
            .iter()
            .any(|e| e.content.contains("onErrorCaptured"))
}

/// Check if a component uses Suspense.
fn uses_suspense(analysis: &vize_semantic::Croquis) -> bool {
    vize_semantic::facts::used_component_contains(analysis, "Suspense")
        || vize_semantic::facts::used_component_name_list(analysis)
            .iter()
            .any(|c| c.as_str() == "Suspense")
}

/// Find browser-only API usage in a component.
fn find_browser_api_usage(
    analysis: &Croquis,
) -> Vec<(CompactString, u32, &'static str, DiagnosticSource)> {
    let mut usages = Vec::new();

    let browser_apis = [
        ("window", "Browser global"),
        ("document", "DOM API"),
        ("navigator", "Browser API"),
        ("localStorage", "Web Storage"),
        ("sessionStorage", "Web Storage"),
        ("location", "Browser location"),
        ("history", "Browser history"),
        ("fetch", "Fetch API"), // Note: fetch is available in Node 18+, but behavior differs
        ("XMLHttpRequest", "XHR"),
        ("WebSocket", "WebSocket"),
        ("IntersectionObserver", "Intersection Observer"),
        ("ResizeObserver", "Resize Observer"),
        ("MutationObserver", "Mutation Observer"),
        ("requestAnimationFrame", "Animation API"),
        ("cancelAnimationFrame", "Animation API"),
        ("getComputedStyle", "CSSOM"),
        ("matchMedia", "Media Query"),
        ("alert", "Browser dialog"),
        ("confirm", "Browser dialog"),
        ("prompt", "Browser dialog"),
    ];

    // Template expressions must resolve through their lexical reads. Text
    // scanning mistakes static properties for globals (`place.location`) and
    // cannot see setup/template bindings that shadow browser names.
    for expr in &analysis.template_expressions {
        let Some(identifiers) = extract_identifiers_checked(expr.content.as_str()) else {
            continue;
        };
        for (api, context) in &browser_apis {
            if identifiers.iter().any(|name| name.as_str() == *api)
                && !template_identifier_is_shadowed(analysis, expr.scope_id, api)
            {
                usages.push((
                    CompactString::new(*api),
                    expr.start,
                    *context,
                    DiagnosticSource::Template,
                ));
            }
        }
    }

    for (api, offset) in analysis.setup_context.browser_globals() {
        // Empty names are mount-resource markers, not browser globals.
        if api.is_empty() {
            continue;
        }
        let context = browser_apis
            .iter()
            .find(|(name, _)| *name == api.as_str())
            .map(|(_, context)| *context)
            .unwrap_or("Browser global");
        usages.push((api.clone(), *offset, context, DiagnosticSource::Script));
    }

    usages
}

fn template_identifier_is_shadowed(analysis: &Croquis, scope_id: ScopeId, name: &str) -> bool {
    if analysis.bindings.contains(name) {
        return true;
    }

    analysis
        .scopes
        .bindings_visible_from(scope_id)
        .into_iter()
        .find(|(candidate, _, _)| *candidate == name)
        .is_some_and(|(_, _, kind)| {
            !matches!(
                kind,
                ScopeKind::JsGlobalUniversal
                    | ScopeKind::JsGlobalBrowser
                    | ScopeKind::JsGlobalNode
                    | ScopeKind::JsGlobalDeno
                    | ScopeKind::JsGlobalBun
                    | ScopeKind::VueGlobal
            )
        })
}

fn is_in_client_only_context(analysis: &vize_semantic::Croquis, offset: u32) -> bool {
    for scope in analysis.scopes.iter() {
        if scope.span.start <= offset && offset <= scope.span.end {
            if scope.kind == vize_semantic::ScopeKind::ClientOnly {
                return true;
            }

            for &parent_id in &scope.parents {
                if let Some(parent) = analysis.scopes.get_scope(parent_id)
                    && parent.kind == vize_semantic::ScopeKind::ClientOnly
                {
                    return true;
                }
            }
        }
    }

    false
}

#[cfg(test)]
mod tests {
    use super::{BoundaryKind, find_browser_api_usage};
    use vize_carton::CompactString;
    use vize_semantic::{Croquis, ScopeId, TemplateExpression, TemplateExpressionKind};

    #[test]
    fn test_boundary_kind() {
        let kind = BoundaryKind::Error;
        assert_eq!(kind, BoundaryKind::Error);
    }

    #[test]
    fn template_browser_api_does_not_match_name_prefixes() {
        let mut analysis = Croquis::new();
        for content in [
            "confirmationMessage",
            "confirmDeleting",
            "fetchItems",
            "window.innerWidth",
            "confirm()",
        ] {
            analysis.template_expressions.push(TemplateExpression {
                content: CompactString::new(content),
                kind: TemplateExpressionKind::VOn,
                start: 0,
                end: content.len() as u32,
                scope_id: ScopeId::ROOT,
                vif_guard: None,
            });
        }

        let names: Vec<_> = find_browser_api_usage(&analysis)
            .into_iter()
            .map(|(name, _, _, _)| name.clone())
            .collect();
        assert!(names.iter().any(|name| name == "window"), "{names:?}");
        assert!(names.iter().any(|name| name == "confirm"), "{names:?}");
        assert_eq!(
            names
                .iter()
                .filter(|name| name.as_str() == "confirm")
                .count(),
            1
        );
        assert!(!names.iter().any(|name| name == "fetch"), "{names:?}");
    }
}
