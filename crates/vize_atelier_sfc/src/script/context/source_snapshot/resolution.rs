use std::path::{Path, PathBuf};
use vize_carton::ToCompactString;

use super::directory_index::Probe;
use super::{ResolutionScope, TypeSourceSnapshot, lexical_path, source_path};
use crate::script::context::batch_epoch::current_batch_epoch;
use crate::script::context::external_types::resolution::{
    project, resolve_import_path_with_project,
};

mod value;

const EXTENSIONS: &[&str] = &[
    ".ts", ".tsx", ".d.ts", ".mts", ".cts", ".js", ".jsx", ".vue",
];
const INDEX_NAMES: &[&str] = &[
    "index.ts",
    "index.tsx",
    "index.d.ts",
    "index.mts",
    "index.cts",
    "index.js",
    "index.jsx",
    "index.vue",
];

impl TypeSourceSnapshot {
    pub fn resolve_import(&self, current_file: &Path, specifier: &str) -> Option<PathBuf> {
        self.resolve_import_from_identity(&self.public_identity(current_file), specifier)
    }

    /// Resolve from an importer identity this snapshot already produced.
    ///
    /// A type world resolves every import of every module it visits. Those
    /// importers are identities returned by this snapshot, so canonicalizing
    /// each one again costs a `realpath` per import and dominates a
    /// workspace-wide scan. Public importers still refresh on every call.
    pub(in crate::script::context) fn resolve_import_from_identity(
        &self,
        current_file: &Path,
        specifier: &str,
    ) -> Option<PathBuf> {
        // The uncached compatibility package resolver rejects node_modules,
        // even when it is the filename. Parentless paths also differ from a
        // normal importer in the root directory. Keep these rare file contexts
        // separate while retaining their positive and negative snapshot cells.
        let scope = match current_file.parent() {
            Some(directory)
                if !current_file
                    .file_name()
                    .is_some_and(|name| name == "node_modules") =>
            {
                ResolutionScope::Directory(directory.to_path_buf())
            }
            _ => ResolutionScope::File(current_file.to_path_buf()),
        };
        // The cache key is the importer directory and the exact specifier.
        // A bare specifier also reads the nearest tsconfig `paths` when this
        // snapshot was not already bound to a project. Relative imports stay
        // directory-local. Canon's contextual package route resolver remains
        // separate.
        let key = (scope, specifier.to_compact_string());
        let entry = self
            .resolutions
            .lock()
            .ok()?
            .entry(key)
            .or_default()
            .clone();
        // A shared import resolves once. Filesystem work never holds the map
        // lock, so unrelated directories and specifiers can resolve in parallel.
        entry
            .get_or_init(|| self.resolve_uncached(current_file, specifier))
            .clone()
    }

    fn resolve_uncached(&self, current_file: &Path, specifier: &str) -> Option<PathBuf> {
        // A lint snapshot is not given a project up front. Discover the same
        // tsconfig the compiler uses, so `paths` and package conditions apply
        // to bare specifiers. Relative imports do not consult it.
        let discovered = if self.project.is_none()
            && !specifier.starts_with('.')
            && !Path::new(specifier).is_absolute()
        {
            project::for_file(current_file).ok().flatten()
        } else {
            None
        };
        let project = self
            .project
            .as_deref()
            .filter(|project| project.is_configured())
            .or(discovered.as_deref());
        if !specifier.starts_with('.')
            && !Path::new(specifier).is_absolute()
            && let Some(project) = project
            && let Some(path) =
                project.resolve(specifier, |candidate| self.resolve_candidate(&candidate))
        {
            return Some(path);
        }
        let candidate = if specifier.starts_with('.') {
            Some(current_file.parent()?.join(specifier))
        } else if specifier.starts_with('/') {
            Some(PathBuf::from(specifier))
        } else if project.is_none()
            && let Some(rest) = specifier.strip_prefix("@/")
        {
            current_file
                .parent()?
                .ancestors()
                .find(|path| path.file_name().is_some_and(|name| name == "src"))
                .map(|src| src.join(rest))
        } else {
            None
        };
        if let Some(candidate) = candidate {
            return self.resolve_candidate(&candidate);
        }
        // Package exports are handled by the existing package resolver. Source
        // reads still go through this snapshot once the module is identified.
        resolve_import_path_with_project(current_file, specifier, project, current_batch_epoch())
    }

    fn exists(&self, candidate: &Path) -> Option<PathBuf> {
        if let Ok(existing) = self.existing.lock()
            && let Some(found) = existing.get(candidate)
        {
            return Some(found.clone());
        }
        // A regular file its directory proves is no link takes its identity
        // from that directory, which is canonicalized once per snapshot, and
        // needs no `realpath`: probes freeze hits only, like `existing`.
        // Everything else is probed again on every call.
        let (listed, absent) = match self.probe_candidate(candidate) {
            Probe::Found(path) => (Some(path), false),
            Probe::Absent(physical) => {
                // The lexical spelling names the same missing path, so the
                // lexical fallback below would probe it a second time.
                if self.overlays.is_empty() && lexical_path(candidate) == physical {
                    return None;
                }
                (None, true)
            }
            Probe::Unknown => (None, false),
        };
        let on_disk = listed.is_some() || (!absent && candidate.is_file());

        // Without overlays, a probe that is no file under either its physical or
        // its lexical spelling resolves to nothing. `source_path` would spend
        // two `realpath` calls to reach the same miss.
        if self.overlays.is_empty() && !on_disk {
            let lexical = lexical_path(candidate);
            if lexical == candidate || !lexical.is_file() {
                return None;
            }
        }
        let found = match listed {
            Some(path) => path,
            None => {
                let path = source_path(candidate);
                (self.overlays.contains_key(&path) || path.is_file()).then_some(path)?
            }
        };
        if let Ok(mut existing) = self.existing.lock() {
            existing.insert(candidate.to_path_buf(), found.clone());
        }
        Some(found)
    }

    fn resolve_candidate(&self, candidate: &Path) -> Option<PathBuf> {
        // Match the compatibility resolver's JS-to-TypeScript preference.
        let replacements: &[&str] = match candidate.extension().and_then(|ext| ext.to_str()) {
            Some("js") => &["ts", "tsx", "d.ts"],
            Some("jsx") => &["tsx", "ts", "d.ts"],
            Some("mjs") => &["mts", "d.mts", "ts", "d.ts"],
            Some("cjs") => &["cts", "d.cts", "ts", "d.ts"],
            _ => &[],
        };
        for extension in replacements {
            if let Some(path) = self.exists(&candidate.with_extension(extension)) {
                return Some(path);
            }
        }
        if let Some(path) = self.exists(candidate) {
            return Some(path);
        }
        for extension in EXTENSIONS {
            let mut path = candidate.as_os_str().to_os_string();
            path.push(extension);
            if let Some(path) = self.exists(Path::new(&path)) {
                return Some(path);
            }
        }
        for name in INDEX_NAMES {
            if let Some(path) = self.exists(&candidate.join(name)) {
                return Some(path);
            }
        }
        None
    }
}
