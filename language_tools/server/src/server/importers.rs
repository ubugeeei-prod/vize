//! Reverse dependency index for open SFC and script documents.

#[cfg(feature = "native")]
mod canonical;
mod comparable;
mod dependents;
mod resolution;
mod specifiers;
use comparable::{ComparablePaths, comparable_path};
#[cfg(test)]
use resolution::resolve_import;
use resolution::resolve_import_with;

use std::{
    collections::BTreeMap,
    path::{Path, PathBuf},
};

use oxc_span::SourceType;
use parking_lot::{Mutex, RwLock};
use tower_lsp::lsp_types::Url;
use vize_shared_lib::{FxHashMap, FxHashSet};
use vize_typechecker::PackageRouteResolver;

use super::ServerState;
pub(super) use dependents::open_typecheck_dependents;

#[derive(Default)]
pub(super) struct OpenImportIndex {
    inner: RwLock<ImportIndexData>,
    canonical: RwLock<ImportIndexData>,
    package_routes: Mutex<PackageRouteResolver>,
}

#[derive(Default)]
struct ImportIndexData {
    by_dependency: BTreeMap<PathBuf, FxHashSet<Url>>,
    by_importer: FxHashMap<Url, Vec<PathBuf>>,
}

impl OpenImportIndex {
    pub(super) fn with_package_routes(package_routes: PackageRouteResolver) -> Self {
        Self {
            inner: RwLock::default(),
            canonical: RwLock::default(),
            package_routes: Mutex::new(package_routes),
        }
    }

    #[cfg(feature = "native")]
    pub(super) fn update(&self, importer: &Url, source: &str) {
        self.commit_update(importer, self.prepare_update(importer, source));
    }

    pub(super) fn prepare_update(&self, importer: &Url, source: &str) -> Vec<PathBuf> {
        importer
            .to_file_path()
            .ok()
            .map(|path| {
                let mut package_routes = self.package_routes.lock();
                // One edit is one view of the filesystem: each route input is
                // validated once for the whole update, not once per lookup.
                let _validation = package_routes.validation_scope();
                collect_dependencies(&path, importer, source, &mut package_routes)
            })
            .unwrap_or_default()
    }

    /// Commit a prepared source's edges without parsing or resolving paths.
    pub(super) fn commit_update(&self, importer: &Url, dependencies: Vec<PathBuf>) {
        remove_importer(&mut self.canonical.write(), importer);
        let mut index = self.inner.write();
        remove_importer(&mut index, importer);

        for dependency in &dependencies {
            index
                .by_dependency
                .entry(dependency.clone())
                .or_default()
                .insert(importer.clone());
        }
        if !dependencies.is_empty() {
            index.by_importer.insert(importer.clone(), dependencies);
        }
    }

    pub(super) fn remove(&self, importer: &Url) {
        remove_importer(&mut self.inner.write(), importer);
        remove_importer(&mut self.canonical.write(), importer);
    }

    pub(super) fn clear(&self) {
        let mut index = self.inner.write();
        index.by_dependency.clear();
        index.by_importer.clear();
        *self.canonical.write() = ImportIndexData::default();
        self.package_routes.lock().clear();
    }

    fn importers(&self, dependency: &Path) -> Vec<Url> {
        let dependency = comparable_path(dependency);
        let index = self.inner.read();
        let canonical = self.canonical.read();
        let mut importers = [&*index, &*canonical]
            .into_iter()
            .flat_map(|index| {
                index
                    .by_dependency
                    .range(dependency.clone()..)
                    .take_while(|(path, _)| path.starts_with(&dependency))
                    .flat_map(|(_, importers)| importers.iter().cloned())
            })
            .collect::<FxHashSet<_>>()
            .into_iter()
            .collect::<Vec<_>>();
        importers.sort();
        importers
    }

    #[cfg(any(test, feature = "native"))]
    fn dependency_paths(&self, dependency: &Path) -> Vec<PathBuf> {
        let dependency = comparable_path(dependency);
        let index = self.inner.read();
        let canonical = self.canonical.read();
        let mut paths: Vec<_> = [&*index, &*canonical]
            .into_iter()
            .flat_map(|index| {
                index
                    .by_dependency
                    .range(dependency.clone()..)
                    .take_while(|(path, _)| path.starts_with(&dependency))
                    .map(|(path, _)| path.clone())
            })
            .collect();
        paths.sort();
        paths.dedup();
        paths
    }
}

fn remove_importer(index: &mut ImportIndexData, importer: &Url) {
    let Some(dependencies) = index.by_importer.remove(importer) else {
        return;
    };
    for dependency in dependencies {
        if let Some(importers) = index.by_dependency.get_mut(&dependency) {
            importers.remove(importer);
            if importers.is_empty() {
                index.by_dependency.remove(&dependency);
            }
        }
    }
}

pub(super) fn open_importers(state: &ServerState, dependency: &Url) -> Vec<Url> {
    dependency
        .to_file_path()
        .ok()
        .map(|path| state.open_imports.importers(&path))
        .unwrap_or_default()
}

#[cfg(any(test, feature = "native"))]
pub(super) fn indexed_dependency_paths(state: &ServerState, dependency: &Path) -> Vec<PathBuf> {
    state.open_imports.dependency_paths(dependency)
}

impl ServerState {
    #[cfg(feature = "native")]
    pub(crate) fn open_importers(&self, dependency: &Url) -> Vec<Url> {
        open_importers(self, dependency)
    }
}

fn collect_dependencies(
    importer: &Path,
    importer_uri: &Url,
    source: &str,
    package_routes: &mut PackageRouteResolver,
) -> Vec<PathBuf> {
    let Some(importer_dir) = importer.parent() else {
        return Vec::new();
    };
    let mut comparable = ComparablePaths::default();
    if importer
        .extension()
        .is_none_or(|extension| extension != "vue")
    {
        let Ok(source_type) = SourceType::from_path(importer) else {
            return Vec::new();
        };
        let mut dependencies = FxHashSet::default();
        collect_script_dependencies(
            source,
            source_type,
            importer_dir,
            Some(importer_uri),
            package_routes,
            &mut comparable,
            &mut dependencies,
        );
        return dependencies.into_iter().collect();
    }
    let Some(descriptor) = vize_incremental::parse_descriptor(&importer.to_string_lossy(), source)
    else {
        return Vec::new();
    };
    let mut dependencies = FxHashSet::default();
    for script in descriptor
        .script
        .iter()
        .chain(descriptor.script_setup.iter())
    {
        collect_script_dependencies(
            script.content.as_ref(),
            source_type(script.lang.as_deref()),
            importer_dir,
            Some(importer_uri),
            package_routes,
            &mut comparable,
            &mut dependencies,
        );
    }
    dependencies.into_iter().collect()
}

fn collect_script_dependencies(
    source: &str,
    source_type: SourceType,
    importer_dir: &Path,
    importer_uri: Option<&Url>,
    package_routes: &mut PackageRouteResolver,
    comparable: &mut ComparablePaths,
    dependencies: &mut FxHashSet<PathBuf>,
) {
    for specifier in specifiers::collect(source, source_type) {
        let specifier = specifier.as_str();
        let mut resolved = resolve_import_with(importer_dir, specifier, package_routes, comparable);
        // A bare specifier's package route was just looked up from this
        // directory with the same options, so the fallback only adds relative
        // and project-alias targets. Asking `resolve_import_specifier` would
        // repeat that failed lookup through a fresh, uncached resolver that
        // re-`lstat`s every route input on every edit.
        if !resolved.target_found
            && let Some(dependency) = importer_uri.and_then(|uri| {
                crate::ide::definition::import_resolver::resolve_authored_import_specifier(
                    uri, specifier,
                )
            })
        {
            resolved.dependencies.push(dependency);
        }
        for dependency in resolved.dependencies {
            // Package lookups intentionally retain logical paths so a future
            // symlink can be observed. Normalize them at the index boundary,
            // where lookups use the same comparable spelling; this also
            // collapses platform aliases such as macOS `/var` -> `/private/var`
            // without erasing the resolver's logical package identity.
            dependencies.insert(comparable.get(&dependency));
        }
    }
}

fn source_type(lang: Option<&str>) -> SourceType {
    match lang.unwrap_or("js") {
        "ts" => SourceType::ts(),
        "tsx" => SourceType::tsx(),
        "jsx" => SourceType::jsx(),
        _ => SourceType::mjs(),
    }
}

#[cfg(test)]
mod directory_tests;

#[cfg(test)]
mod tests {
    use super::{open_importers, resolve_import};
    use crate::server::ServerState;
    use tower_lsp::lsp_types::Url;
    use vize_typechecker::PackageRouteResolver;

    #[test]
    fn index_tracks_and_removes_open_sfc_imports() {
        let dir = tempfile::tempdir().unwrap();
        let child = dir.path().join("Child.vue");
        let parent = dir.path().join("Parent.vue");
        std::fs::write(&child, "<template />").unwrap();
        std::fs::write(&parent, "<template />").unwrap();
        let child_uri = Url::from_file_path(&child).unwrap();
        let parent_uri = Url::from_file_path(&parent).unwrap();
        let state = ServerState::new();
        let source = "<script setup lang=\"ts\">import Child from './Child'</script>";

        state.update_virtual_docs(&parent_uri, source);
        assert_eq!(open_importers(&state, &child_uri), vec![parent_uri.clone()]);

        state.update_virtual_docs(&parent_uri, "<script setup>const local = 1</script>");
        assert!(open_importers(&state, &child_uri).is_empty());
    }

    #[test]
    fn index_keeps_import_identity_across_dependency_creation_and_deletion() {
        let dir = tempfile::tempdir().unwrap();
        let child = dir.path().join("CreatedLater.vue");
        let parent = dir.path().join("Parent.vue");
        std::fs::write(&parent, "<template />").unwrap();
        let child_uri = Url::from_file_path(&child).unwrap();
        let parent_uri = Url::from_file_path(&parent).unwrap();
        let state = ServerState::new();
        let source = "<script setup lang=\"ts\">import Child from './CreatedLater.vue'</script>";

        state.update_virtual_docs(&parent_uri, source);
        assert_eq!(open_importers(&state, &child_uri), vec![parent_uri.clone()]);

        std::fs::write(&child, "<template />").unwrap();
        assert_eq!(open_importers(&state, &child_uri), vec![parent_uri.clone()]);

        std::fs::remove_file(&child).unwrap();
        assert_eq!(open_importers(&state, &child_uri), vec![parent_uri.clone()]);

        #[cfg(unix)]
        {
            let target = dir.path().join("Actual.vue");
            std::fs::write(&target, "<template />").unwrap();
            std::os::unix::fs::symlink(&target, &child).unwrap();
            assert_eq!(open_importers(&state, &child_uri), vec![parent_uri]);
        }
    }

    #[test]
    fn index_tracks_script_module_specifier_forms() {
        let dir = tempfile::tempdir().unwrap();
        let child = dir.path().join("Child.vue");
        let consumer = dir.path().join("Consumer.tsx");
        std::fs::write(&child, "<template />").unwrap();
        std::fs::write(&consumer, "import Child from './Child.vue';\n").unwrap();
        let child_uri = Url::from_file_path(&child).unwrap();
        let consumer_uri = Url::from_file_path(&consumer).unwrap();
        let state = ServerState::new();

        for source in [
            "import Child from './Child.vue';\n",
            "export { default as Child } from './Child.vue';\n",
            "export * from './Child.vue';\n",
            "const Child = import('./Child.vue');\n",
            "const Child = require('./Child.vue');\n",
            "type Child = typeof import('./Child.vue');\n",
        ] {
            state.update_virtual_docs(&consumer_uri, source);
            assert_eq!(
                open_importers(&state, &child_uri),
                vec![consumer_uri.clone()],
                "{source}",
            );
        }
    }

    #[test]
    fn index_resolves_explicit_script_dependencies_and_query_suffixes() {
        let dir = tempfile::tempdir().unwrap();
        let child = dir.path().join("types.ts");
        let parent = dir.path().join("Parent.vue");
        std::fs::write(&child, "export type Count = number").unwrap();
        std::fs::write(&parent, "<template />").unwrap();
        let child_uri = Url::from_file_path(&child).unwrap();
        let parent_uri = Url::from_file_path(&parent).unwrap();
        let state = ServerState::new();
        let source = "<script>import './types.ts?raw'</script>";

        state.update_virtual_docs(&parent_uri, source);
        assert_eq!(open_importers(&state, &child_uri), vec![parent_uri]);
    }

    #[test]
    fn index_resolves_extensionless_imports_with_dotted_basenames() {
        let dir = tempfile::tempdir().unwrap();
        let dependency = dir.path().join("x.use.ts");
        let parent = dir.path().join("Parent.vue");
        std::fs::write(&dependency, "export const useX = () => 1").unwrap();
        std::fs::write(&parent, "<template />").unwrap();
        let dependency_uri = Url::from_file_path(&dependency).unwrap();
        let parent_uri = Url::from_file_path(&parent).unwrap();
        let state = ServerState::new();
        let source = "<script setup lang=\"ts\">import { useX } from './x.use'; useX()</script>";

        state.update_virtual_docs(&parent_uri, source);

        assert_eq!(open_importers(&state, &dependency_uri), vec![parent_uri]);
    }

    #[test]
    fn index_resolves_package_export_declaration_variants() {
        let dir = tempfile::tempdir().unwrap();
        let package = dir.path().join("node_modules/vue-router");
        let parent = dir.path().join("Parent.vue");
        let module_declaration = package.join("routes.d.mts");
        let common_declaration = package.join("plugin.d.cts");
        std::fs::create_dir_all(&package).unwrap();
        std::fs::write(
            package.join("package.json"),
            r#"{
  "exports": {
    "./auto-routes": { "types": "./routes.d.mts" },
    "./volar/plugin": { "types": "./plugin.d.cts" }
  }
}"#,
        )
        .unwrap();
        std::fs::write(
            &module_declaration,
            "export declare const routes: unknown[]",
        )
        .unwrap();
        std::fs::write(&common_declaration, "export declare const plugin: unknown").unwrap();
        std::fs::write(&parent, "<template />").unwrap();
        let parent_uri = Url::from_file_path(&parent).unwrap();
        let module_uri = Url::from_file_path(&module_declaration).unwrap();
        let common_uri = Url::from_file_path(&common_declaration).unwrap();
        let state = ServerState::new();
        let source = r#"<script setup lang="ts">
import { routes } from 'vue-router/auto-routes'
import { plugin } from 'vue-router/volar/plugin'
void routes
void plugin
</script>"#;

        state.update_virtual_docs(&parent_uri, source);

        assert_eq!(
            open_importers(&state, &module_uri),
            vec![parent_uri.clone()]
        );
        assert_eq!(open_importers(&state, &common_uri), vec![parent_uri]);
    }

    #[test]
    fn exact_directory_specifiers_resolve_index_files() {
        let dir = tempfile::tempdir().unwrap();
        let source_dir = dir.path().join("src");
        let source_index = source_dir.join("index.ts");
        let parent_index = dir.path().join("index.ts");
        std::fs::create_dir_all(&source_dir).unwrap();
        std::fs::write(&source_index, "export const source = true").unwrap();
        std::fs::write(&parent_index, "export const parent = true").unwrap();
        std::fs::write(dir.path().join("src.vue"), "<template />").unwrap();
        let mut routes = PackageRouteResolver::default();

        assert_eq!(
            resolve_import(&source_dir, ".?raw", &mut routes).dependencies,
            [std::fs::canonicalize(&source_index).unwrap()]
        );
        assert_eq!(
            resolve_import(&source_dir, "..#parent", &mut routes).dependencies,
            [std::fs::canonicalize(&parent_index).unwrap()]
        );
    }
}
