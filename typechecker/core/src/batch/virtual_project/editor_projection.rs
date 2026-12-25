//! One generated document, including source maps, for both native editor
//! overlays and the materialized project. Mixing two producers under one URI
//! makes references query offsets from a different program than diagnostics.

use crate::batch::import_rewriter::ModuleSpecifierFactsCache;

use super::{VirtualProject, VueDocumentVirtualTs, VueDocumentVirtualTsOptions};
use std::path::{Path, PathBuf};
use vize_carton::{String, cstr};

impl VirtualProject {
    /// Keep reachable implementation files in one stable configured project.
    /// Declarations and package internals stay inferred through their imports.
    pub fn editor_query_paths(&self, host: &Path) -> Vec<PathBuf> {
        let mut paths = self
            .registered_original_paths_sorted()
            .into_iter()
            .filter(|source| {
                !vize_typechecker_config::paths::is_declaration_file(source)
                    && !source
                        .components()
                        .any(|part| part.as_os_str() == "node_modules")
            })
            .filter_map(|source| self.preferred_materialized_path_for_original(&source))
            .collect::<Vec<_>>();
        paths.extend(self.preferred_materialized_path_for_original(host));
        paths.sort();
        paths.dedup();
        paths
    }

    /// Include failed probes: creating a previously missing dependency, or a
    /// higher-priority TypeScript companion, changes native module identity.
    pub fn editor_resolution_inputs(&self) -> Vec<PathBuf> {
        self.editor_resolution_inputs_inner(None)
    }

    /// Reuse syntax from this preparation, while resolving every probe again.
    pub fn editor_resolution_inputs_with_import_facts(
        &self,
        facts: &mut ModuleSpecifierFactsCache,
    ) -> Vec<PathBuf> {
        self.editor_resolution_inputs_inner(Some(facts))
    }

    fn editor_resolution_inputs_inner(
        &self,
        mut facts: Option<&mut ModuleSpecifierFactsCache>,
    ) -> Vec<PathBuf> {
        let aliases = self.dependency_alias_map();
        let may_have_authored_vue_ts = self
            .source_artifacts
            .values()
            .any(|artifacts| !artifacts.authored_vue_ts_specifiers.is_empty());
        let mut inputs = self.javascript_twin_resolution_inputs();
        for file in self.virtual_files_sorted() {
            let Some(source) = self.pre_rewrite_code(file).or_else(|| {
                self.original_content_for_virtual(&file.virtual_path)
                    .map(std::borrow::Cow::Borrowed)
            }) else {
                continue;
            };
            let Some(source_type) = super::build::source_type_for_path(&file.virtual_path) else {
                continue;
            };
            let occurrences = match facts.as_deref_mut() {
                Some(facts) => facts.collect_occurrences(&source, source_type),
                None => self
                    .rewriter
                    .collect_all_specifier_occurrences(&source, source_type),
            };
            for (specifier, _) in occurrences {
                let resolved = self.resolve_file_dependency_with_inputs(
                    file,
                    &specifier,
                    &aliases,
                    may_have_authored_vue_ts,
                );
                inputs.extend(resolved.1);
            }
        }
        inputs.sort();
        inputs.dedup();
        inputs
    }

    /// A JSDoc SFC keeps both sibling probes even while an existing twin
    /// forces TypeScript projection. Probe the registration's physical path,
    /// exactly like the generator's collision check.
    fn javascript_twin_resolution_inputs(&self) -> Vec<PathBuf> {
        let mut inputs = Vec::new();
        for artifacts in self
            .source_artifacts
            .values()
            .filter(|artifacts| artifacts.observes_javascript_twins)
        {
            let source = &artifacts.canonical_original;
            for twin in [
                source.with_extension("vue.js"),
                source.with_extension("vue.jsx"),
            ] {
                include_javascript_twin_probes(twin, &mut inputs);
            }
        }
        inputs
    }

    pub fn editor_script_document(
        &self,
        source: &Path,
    ) -> Option<(PathBuf, crate::batch::RewriteResult)> {
        let source = vize_carton::path::canonicalize_non_verbatim(source);
        let file = self.find_by_original(&source)?;
        if file
            .original_path
            .extension()
            .is_some_and(|extension| extension == "vue")
        {
            return None;
        }
        Some((
            self.preferred_materialized_path_for_original(&source)?,
            crate::batch::RewriteResult {
                code: file.content.clone(),
                source_map: file.source_map.import_map.clone(),
            },
        ))
    }

    pub fn set_editor_document_options(&mut self, options: VueDocumentVirtualTsOptions) {
        self.editor_document_options = Some(options);
    }

    /// Resolve relative and alias edges after the complete reachable graph is
    /// registered. Out-of-root modules have private mirror identities, so an
    /// authored `../shared` cannot be left relative to the generated host.
    pub(crate) fn finalize_editor_imports(&mut self) {
        self.finalize_editor_imports_inner(None, None);
    }

    pub fn finalize_editor_imports_with_import_facts(
        &mut self,
        facts: &mut ModuleSpecifierFactsCache,
    ) {
        self.finalize_editor_imports_inner(None, Some(facts));
    }

    /// Finalize one source registered again into an otherwise final graph.
    pub fn finalize_editor_imports_of(
        &mut self,
        source: &Path,
        facts: &mut ModuleSpecifierFactsCache,
    ) {
        let owned = self
            .source_artifacts
            .get(source)
            .map(|owner| owner.virtual_paths.clone())
            .unwrap_or_default();
        self.finalize_editor_imports_inner(Some(&owned), Some(facts));
    }

    fn finalize_editor_imports_inner(
        &mut self,
        only: Option<&[PathBuf]>,
        mut facts: Option<&mut ModuleSpecifierFactsCache>,
    ) {
        if self.editor_document_options.is_none() {
            return;
        }
        let aliases = self.dependency_alias_map();
        let may_have_authored_vue_ts = self
            .source_artifacts
            .values()
            .any(|artifacts| !artifacts.authored_vue_ts_specifiers.is_empty());
        let files = match only {
            Some(paths) => paths
                .iter()
                .filter_map(|path| self.virtual_files.get(path))
                .collect(),
            None => self.virtual_files_sorted(),
        };
        let rewrites = files
            .into_iter()
            .filter_map(|file| {
                let source = self.module_source(file)?;
                let resolver = |specifier: &str, _| {
                    let path = self.resolve_file_dependency(
                        file,
                        specifier,
                        &aliases,
                        may_have_authored_vue_ts,
                    )?;
                    let target =
                        self.find_by_original(&vize_carton::path::canonicalize_non_verbatim(&path));
                    if vize_typechecker_config::paths::is_declaration_file(&path) {
                        let identity =
                            target.map_or(path.as_path(), |target| target.virtual_path.as_path());
                        let path = crate::batch::declaration_module_path(identity);
                        return Some(path.to_string_lossy().replace('\\', "/"));
                    }
                    let target = target?;
                    Some(self.editor_module_specifier(specifier, target).into())
                };
                let source_type = super::build::source_type_for_path(&file.virtual_path)?;
                let rewritten = match facts.as_deref_mut() {
                    Some(facts) => self
                        .rewriter
                        .rewrite_with_alias_resolver_and_missing_vue_policy_cached(
                            &source,
                            source_type,
                            file.original_path.parent(),
                            &resolver,
                            true,
                            facts,
                        ),
                    None => self
                        .rewriter
                        .rewrite_with_alias_resolver_and_missing_vue_policy(
                            &source,
                            source_type,
                            file.original_path.parent(),
                            &resolver,
                            true,
                        ),
                };
                Some((file.virtual_path.clone(), rewritten))
            })
            .collect::<Vec<_>>();
        for (path, rewritten) in rewrites {
            self.replace_virtual_content(&path, rewritten.code, rewritten.source_map);
        }
    }

    /// Spell a mirrored module with the authored edge's extension style. An
    /// extensionless or `.js` import must not gain a `.ts` suffix that adds
    /// TS5097 (#10753); an authored `.ts` import keeps its configured policy.
    /// Canon-owned routes such as `.vue.ts` keep their generated spelling.
    fn editor_module_specifier(&self, authored: &str, target: &super::VirtualFile) -> String {
        let spelled: String = target
            .virtual_path
            .to_string_lossy()
            .replace('\\', "/")
            .into();
        if target.original_path.file_name() != target.virtual_path.file_name() {
            return spelled;
        }
        let Some((ts, js, stem)) = [
            (".ts", ".js"),
            (".tsx", ".jsx"),
            (".mts", ".mjs"),
            (".cts", ".cjs"),
        ]
        .into_iter()
        .find_map(|(ts, js)| Some((ts, js, spelled.strip_suffix(ts)?))) else {
            return spelled;
        };
        match Path::new(authored)
            .extension()
            .and_then(|extension| extension.to_str())
        {
            Some("ts" | "tsx" | "mts" | "cts") => spelled,
            Some("js" | "jsx" | "mjs" | "cjs") => cstr!("{stem}{js}"),
            // Extensionless probing reaches only `.ts`, then `.tsx`.
            _ if ts == ".ts"
                || (ts == ".tsx"
                    && !self
                        .virtual_files
                        .contains_key(&target.virtual_path.with_extension("ts"))) =>
            {
                stem.into()
            }
            _ => spelled,
        }
    }

    pub fn editor_vue_document(&self, source: &Path) -> Option<(PathBuf, VueDocumentVirtualTs)> {
        let source = vize_carton::path::canonicalize_non_verbatim(source);
        let file = self.find_by_original(&source)?;
        let pre_rewrite_code = vize_carton::String::from(self.pre_rewrite_code(file)?.as_ref());
        let path = self.preferred_materialized_path_for_original(&source)?;
        self.find_by_diagnostic_virtual(&path)?;
        let map = file.source_map.sfc_map.as_ref()?;
        let (source_type, virtual_suffix) = match file.virtual_path.extension()?.to_str()? {
            "tsx" => (oxc_span::SourceType::tsx(), ".tsx"),
            "ts" => (oxc_span::SourceType::ts(), ".ts"),
            "jsx" => (oxc_span::SourceType::jsx(), ".jsx"),
            "js" => (oxc_span::SourceType::jsx(), ".js"),
            _ => return None,
        };
        Some((
            path,
            VueDocumentVirtualTs {
                code: file.content.clone(),
                pre_rewrite_code,
                mapping: map.projection().clone(),
                import_source_map: file.source_map.import_map.clone(),
                source_type,
                virtual_suffix,
            },
        ))
    }
}

/// The file check follows links, while an ordinary input stamp records the
/// link itself. Retain the resolved target too, including a missing target.
fn include_javascript_twin_probes(twin: PathBuf, inputs: &mut Vec<PathBuf>) {
    let mut path = twin;
    // Use the platform's ordinary symlink-following limit; a cycle never
    // names a file and must not turn graph collection into an unbounded walk.
    for _ in 0..40 {
        inputs.push(path.clone());
        let Ok(target) = std::fs::read_link(&path) else {
            break;
        };
        let Some(parent) = path.parent() else {
            break;
        };
        path = parent.join(target);
        if inputs.contains(&path) {
            break;
        }
    }
}

#[cfg(test)]
mod jsdoc_tests {
    use super::*;

    #[test]
    fn editor_projection_keeps_an_authored_javascript_twin() {
        let directory = tempfile::tempdir().unwrap();
        let root = vize_carton::path::canonicalize_non_verbatim(directory.path());
        std::fs::write(
            root.join("tsconfig.json"),
            r#"{"compilerOptions":{"allowJs":true,"checkJs":true}}"#,
        )
        .unwrap();
        let host = root.join("App.vue");
        let twin = root.join("App.vue.js");
        let source = "<script setup>/** @type {number} */ const index = 1;</script>";
        std::fs::write(&host, source).unwrap();
        std::fs::write(&twin, "export const owned = true;").unwrap();
        let mut project = VirtualProject::new(&root).unwrap();
        project.set_editor_document_options(Default::default());
        project.register_path(&host).unwrap();
        project.register_path(&twin).unwrap();
        let probes = project.javascript_twin_resolution_inputs();
        assert_eq!(probes, [twin.clone(), root.join("App.vue.jsx")]);
        let document = project.editor_vue_document(&host).unwrap();
        assert_eq!(document.1.virtual_suffix, ".ts");
        assert_eq!(
            project.find_by_original(&twin).unwrap().content,
            "export const owned = true;"
        );
    }
    #[cfg(unix)]
    #[test]
    fn missing_link_target_is_an_editor_resolution_input() {
        let directory = tempfile::tempdir().unwrap();
        let root = vize_carton::path::canonicalize_non_verbatim(directory.path());
        let twin = root.join("App.vue.js");
        let target = root.join("missing.js");
        std::os::unix::fs::symlink("missing.js", &twin).unwrap();
        let mut probes = Vec::new();
        include_javascript_twin_probes(twin.clone(), &mut probes);
        assert_eq!(probes, [twin, target]);
    }
}
