//! Bounded Vite policy discovery, independent of the retained TypeScript owner.
use super::{ObservedLspConfig, Path, ServerState, paths::physical_path};
use vize_canon::ConfigurationObservations;
const VITE: [&str; 6] = [
    "vite.config.ts",
    "vite.config.mts",
    "vite.config.cts",
    "vite.config.js",
    "vite.config.mjs",
    "vite.config.cjs",
];

impl ServerState {
    pub(in crate::server::state) fn load_observed_context_config(
        &self,
        directory: &Path,
    ) -> ObservedLspConfig {
        let owner = self
            .project_contexts
            .owner
            .read()
            .as_ref()
            .and_then(super::Weak::upgrade);
        let roots = owner.as_deref().unwrap_or(self).workspace_root_paths();
        let physical = physical_path(directory);
        let workspace = roots
            .iter()
            .filter_map(|root| {
                let canonical = physical_path(root);
                physical.strip_prefix(&canonical).ok().map(|relative| {
                    (
                        root.clone(),
                        root.join(relative),
                        canonical.components().count(),
                    )
                })
            })
            .max_by_key(|(_, _, depth)| *depth);
        let mut before = ConfigurationObservations::default();
        let mut paths = Vec::new();
        let mut selected = directory.to_path_buf();
        if let Some((workspace, mut candidate, _)) = workspace {
            while candidate.starts_with(&workspace) {
                let mut candidates = VITE
                    .iter()
                    .map(|name| candidate.join(name))
                    .collect::<Vec<_>>();
                candidates.push(candidate.join("package.json"));
                // The selection itself consumes presence/absence: capture it before probing
                // or evaluating JS, and retain it for creation/deletion and watcher repair.
                before.extend(&ConfigurationObservations::capture(&candidates));
                paths.extend(candidates);
                if VITE.iter().any(|name| candidate.join(name).is_file()) {
                    selected = candidate;
                    break;
                }
                if candidate.join("package.json").is_file() || candidate == workspace {
                    break;
                }
                let Some(parent) = candidate.parent() else {
                    break;
                };
                candidate = parent.to_path_buf();
            }
        }
        let mut observed = super::load_observed_lsp_config_snapshot(
            Some(&selected),
            &self.configuration_evaluation_session(),
        );
        observed.before.extend(&before);
        observed.loaded.watch_dependencies.extend(paths);
        observed.loaded.watch_dependencies.sort();
        observed.loaded.watch_dependencies.dedup();
        observed
    }
}

#[cfg(test)]
mod tests;
