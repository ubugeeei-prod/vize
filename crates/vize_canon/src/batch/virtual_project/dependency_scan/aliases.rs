//! Effective dependency aliases and solution-style fallback selection.

use super::VirtualProject;
use std::path::Path;

#[expect(
    clippy::disallowed_types,
    reason = "dependency alias API uses std String"
)]
impl VirtualProject {
    /// Effective aliases retain the flattened configuration's original anchors.
    pub(crate) fn dependency_alias_map(&self) -> Vec<(String, String)> {
        let anchored = self.resolved_tsconfig_path();
        let aliases = self.alias_map_of(anchored.as_deref());
        if !aliases.is_empty() {
            return aliases;
        }
        // A solution-style shell (create-vue's default) declares nothing
        // itself; the first referenced config that yields paths wins — the
        // standard app/node split has exactly one (#3915).
        let Some(anchored) = anchored else {
            return aliases;
        };
        for referenced in
            super::super::tsconfig_gen::references::referenced_project_configs(&anchored)
        {
            let referenced_aliases = self.alias_map_of(Some(&referenced));
            if !referenced_aliases.is_empty() {
                return referenced_aliases;
            }
        }
        aliases
    }

    fn alias_map_of(&self, tsconfig_path: Option<&Path>) -> Vec<(String, String)> {
        let Ok(flattened) = self.load_compiler_options_flattened(tsconfig_path) else {
            return Vec::new();
        };
        let Some(paths) = flattened
            .options
            .get("paths")
            .and_then(serde_json::Value::as_object)
        else {
            return Vec::new();
        };
        let mut aliases = Vec::new();
        for (pattern, targets) in paths {
            let Some(targets) = targets.as_array() else {
                continue;
            };
            for target in targets.iter().filter_map(serde_json::Value::as_str) {
                aliases.push((pattern.clone(), target.to_owned()));
            }
        }
        aliases
    }
}
