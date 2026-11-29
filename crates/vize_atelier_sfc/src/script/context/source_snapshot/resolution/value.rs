//! Value-import identities for rules that inspect runtime factory exports.
//!
//! Type-bearing imports retain their separate declaration-first route. Value
//! lookups prefer existing implementation files, exclude declarations, honor
//! package exports, and permit dependency-to-dependency hops. They share only
//! this snapshot's immutable source/directory view, with distinct result keys.

use std::path::{Path, PathBuf};

use vize_carton::{String, ToCompactString};

use super::super::{ResolutionScope, TypeSourceSnapshot};
use crate::script::context::external_types::resolution::{
    conditions, project, split_package_specifier,
};

#[cfg(test)]
mod tests;

impl TypeSourceSnapshot {
    /// Resolve a value import for runtime identity, separately from macro types.
    ///
    /// Existing JavaScript wins over adjacent declarations or TypeScript
    /// counterparts. Relative source imports may resolve missing JavaScript to
    /// checked-in TypeScript. Legacy package entries require one existing
    /// target for both host routes; declarations never prove an implementation.
    pub fn resolve_value_import(&self, current_file: &Path, specifier: &str) -> Option<PathBuf> {
        let current_file = self.public_identity(current_file);
        let strict = javascript_implementation(&current_file);
        // JavaScript implementation hops have runtime file authority, while
        // Vue/TS project sources may use source substitution. Do not share a
        // directory cache cell between those two policies in either order.
        let scope = if strict {
            ResolutionScope::ValueFile(current_file.clone())
        } else {
            current_file.parent().map_or_else(
                || ResolutionScope::ValueFile(current_file.clone()),
                |directory| ResolutionScope::ValueDirectory(directory.to_path_buf()),
            )
        };
        let entry = self
            .resolutions
            .lock()
            .ok()?
            .entry((scope, specifier.to_compact_string()))
            .or_default()
            .clone();
        entry
            .get_or_init(|| self.resolve_value_uncached(&current_file, specifier, strict))
            .clone()
    }

    fn resolve_value_uncached(
        &self,
        current_file: &Path,
        specifier: &str,
        strict: bool,
    ) -> Option<PathBuf> {
        let source_candidate = |candidate: &Path| {
            if strict {
                self.existing_js_entry(candidate)
            } else {
                self.resolve_value_candidate(candidate)
            }
        };
        let bare = !specifier.starts_with('.') && !Path::new(specifier).is_absolute();
        let discovered = if self.project.is_none() && bare {
            project::for_file(current_file).ok().flatten()
        } else {
            None
        };
        let project = self
            .project
            .as_deref()
            .filter(|project| project.is_configured())
            .or(discovered.as_deref());
        // An unsupported project alias must not become an ordinary miss and
        // fall through to a different package. Canonical Vue factory policy
        // is handled by the caller before this ordinary-module lookup.
        if strict && bare && project.is_some() {
            return None;
        }
        if bare
            && let Some(project) = project
            && let Some(path) = project.resolve(specifier, |candidate| source_candidate(&candidate))
        {
            return Some(path);
        }
        if specifier.starts_with('.') {
            return source_candidate(&current_file.parent()?.join(specifier));
        }
        if Path::new(specifier).is_absolute() {
            return source_candidate(Path::new(specifier));
        }
        if project.is_none()
            && let Some(rest) = specifier.strip_prefix("@/")
        {
            let src = current_file
                .parent()?
                .ancestors()
                .find(|path| path.file_name().is_some_and(|name| name == "src"))?;
            return source_candidate(&src.join(rest));
        }
        // Virtual package imports need a host-owned runtime route. A type-only
        // route must not be used as evidence for a value identity.
        if specifier.starts_with('#') || specifier.starts_with("node:") {
            return None;
        }
        let (package, subpath) = split_package_specifier(specifier)?;
        let mut active = vec![String::from("import")];
        if let Some(project) = project {
            active.extend(
                project
                    .package_conditions
                    .iter()
                    .filter(|condition| !matches!(condition.as_str(), "types" | "require"))
                    .cloned(),
            );
        }
        for directory in current_file.parent()?.ancestors() {
            let root = directory.join("node_modules").join(package.as_str());
            if root.is_dir() {
                return self.resolve_value_package(&root, subpath.as_str(), &active);
            }
        }
        None
    }

    fn resolve_value_package(
        &self,
        root: &Path,
        subpath: &str,
        active: &[String],
    ) -> Option<PathBuf> {
        let manifest_path = root.join("package.json");
        let raw = self.read(&manifest_path);
        if raw.is_none() && self.exists(&manifest_path).is_some() {
            return None;
        }
        let manifest = raw
            .as_deref()
            .map(serde_json::from_str::<serde_json::Value>)
            .transpose()
            .ok()?;
        if let Some(manifest) = &manifest {
            // Without an explicit environment route, a browser override may
            // replace this implementation. Do not infer its factory identity.
            if manifest.get("browser").is_some() {
                return None;
            }
            if let Some(exports) = manifest.get("exports") {
                // Compiler conditions do not certify the runtime host. A
                // browser/node/custom branch could select a different wrapper
                // from the same package, including below an `import` branch.
                if !unambiguous_value_exports(exports) {
                    return None;
                }
                return match conditions::resolve(
                    root,
                    raw.as_deref()?,
                    subpath,
                    active,
                    |candidate| self.existing_js_entry(&candidate),
                )? {
                    conditions::Selection::Path(path) => Some(path),
                    conditions::Selection::Excluded => None,
                };
            }
        }
        if subpath.is_empty() {
            let main = match manifest.as_ref().and_then(|manifest| manifest.get("main")) {
                Some(main) => main.as_str()?,
                None => "index.js",
            };
            // Legacy hosts disagree about `module` versus `main` (or index).
            // With no host authority, only one actual, shared entry can prove
            // an identity. Missing JavaScript must not substitute TypeScript
            // here: a runtime may instead choose its own index fallback.
            let main = self.existing_js_entry(&root.join(main))?;
            if let Some(module) = manifest
                .as_ref()
                .and_then(|manifest| manifest.get("module"))
                && self.existing_js_entry(&root.join(module.as_str()?))? != main
            {
                return None;
            }
            return Some(main);
        }
        self.existing_js_entry(&root.join(subpath))
    }

    fn existing_js_entry(&self, candidate: &Path) -> Option<PathBuf> {
        let path = self.value_implementation(candidate)?;
        javascript_implementation(&path).then_some(path)
    }

    fn resolve_value_candidate(&self, candidate: &Path) -> Option<PathBuf> {
        if declaration_path(candidate) {
            return None;
        }
        if let Some(path) = self.value_implementation(candidate) {
            return Some(path);
        }
        let replacements: &[&str] = match candidate
            .extension()
            .and_then(|extension| extension.to_str())
        {
            Some("js") => &["ts", "tsx"],
            Some("jsx") => &["tsx", "ts"],
            Some("mjs") => &["mts", "ts"],
            Some("cjs") => &["cts", "ts"],
            _ => &[],
        };
        for extension in replacements {
            if let Some(path) = self.value_implementation(&candidate.with_extension(extension)) {
                return Some(path);
            }
        }
        for extension in ["js", "jsx", "mjs", "cjs", "ts", "tsx", "mts", "cts", "vue"] {
            let mut file = candidate.as_os_str().to_os_string();
            file.push(".");
            file.push(extension);
            if let Some(path) = self.value_implementation(Path::new(&file)) {
                return Some(path);
            }
        }
        for name in [
            "index.js",
            "index.jsx",
            "index.mjs",
            "index.cjs",
            "index.ts",
            "index.tsx",
            "index.mts",
            "index.cts",
            "index.vue",
        ] {
            if let Some(path) = self.value_implementation(&candidate.join(name)) {
                return Some(path);
            }
        }
        None
    }

    fn value_implementation(&self, candidate: &Path) -> Option<PathBuf> {
        if declaration_path(candidate) {
            return None;
        }
        self.exists(candidate)
            .filter(|path| !declaration_path(path))
    }
}

fn javascript_implementation(path: &Path) -> bool {
    matches!(
        path.extension().and_then(|extension| extension.to_str()),
        Some("js" | "jsx" | "mjs" | "cjs")
    )
}

fn declaration_path(path: &Path) -> bool {
    [".d.ts", ".d.mts", ".d.cts"]
        .iter()
        .any(|suffix| path.as_os_str().to_string_lossy().ends_with(suffix))
}

/// An ESM import has no `types` or `require` route. Other environment
/// conditions need actual host authority before they can prove an identity.
fn unambiguous_value_exports(target: &serde_json::Value) -> bool {
    match target {
        serde_json::Value::String(_) | serde_json::Value::Null => true,
        serde_json::Value::Object(entries) if entries.keys().all(|key| key.starts_with('.')) => {
            entries.values().all(unambiguous_value_exports)
        }
        serde_json::Value::Object(entries) => {
            // The shared type resolver may try a later target after a missing
            // file; runtime hosts instead fail the selected target. Support
            // only a single runtime route, with no array fallback to model.
            entries
                .keys()
                .filter(|condition| matches!(condition.as_str(), "import" | "default"))
                .count()
                <= 1
                && entries.iter().all(|(condition, target)| {
                    matches!(condition.as_str(), "types" | "require")
                        || (matches!(condition.as_str(), "import" | "default")
                            && unambiguous_value_exports(target))
                })
        }
        _ => false,
    }
}
