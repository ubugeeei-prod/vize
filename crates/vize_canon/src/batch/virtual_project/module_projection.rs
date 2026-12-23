//! Resolve lowered module identities after the authored graph is registered.

use std::path::Path;
use std::{borrow::Cow, cell::RefCell};

use rayon::prelude::*;
use vize_carton::FxHashSet;

use super::{VirtualFile, VirtualProject};
use crate::batch::import_rewriter::{
    RewriteSyntaxMode, SyntaxRewrite, VirtualProjectRewriteOptions, apply_captured_vue_stars,
};
use crate::{PackageResolutionContext, PackageResolutionMode};

impl VirtualProject {
    /// The projection text the rewriter read for `file`, when this project
    /// keeps it for module resolution: the materialized code with every
    /// rewritten module literal restored, or that code itself when nothing
    /// was rewritten.
    pub(super) fn pre_rewrite_code<'a>(&'a self, file: &'a VirtualFile) -> Option<Cow<'a, str>> {
        if !self.pre_rewrite_sources.contains(&file.virtual_path) {
            return None;
        }
        Some(
            file.source_map
                .import_map
                .pre_rewrite_text(&file.content)
                .map_or(Cow::Borrowed(file.content.as_str()), |restored| {
                    Cow::Owned(restored.into())
                }),
        )
    }

    /// Module graph edges are resolved from the pre-rewrite projection. A
    /// previous materialized path must never become the next source identity.
    pub(super) fn module_source<'a>(&'a self, file: &'a VirtualFile) -> Option<Cow<'a, str>> {
        self.pre_rewrite_code(file).or_else(|| {
            file.source_map
                .sfc_map
                .is_none()
                .then(|| self.original_content_for_virtual(&file.virtual_path))
                .flatten()
                .map(Cow::Borrowed)
        })
    }

    pub(super) fn finalize_module_imports(&mut self) {
        self.rewrite_final_module_imports();
        // The graph is final: no later pass reads a registration's parse, so
        // none outlives the preparation that made it.
        for artifacts in self.source_artifacts.values_mut() {
            artifacts.rewrite_syntax = None;
        }
    }

    fn rewrite_final_module_imports(&mut self) {
        if self.editor_document_options.is_some() {
            self.authored_vue_ambient_bindings.clear();
            self.finalize_editor_imports();
            return;
        }
        let authored_vue_ts = self
            .source_artifacts
            .values()
            .any(|artifacts| !artifacts.authored_vue_ts_specifiers.is_empty());
        let ambient = self.authored_vue_fallback_bindings();
        let ambient_importers = ambient
            .keys()
            .chain(self.authored_vue_ambient_bindings.keys())
            .cloned()
            .collect::<FxHashSet<_>>();
        let full_projection = self.jsx_typecheck
            || authored_vue_ts
            || self.virtual_files.values().any(is_denied_javascript_sfc);
        if !full_projection && ambient_importers.is_empty() {
            self.finalize_declaration_imports();
            return;
        }

        if !full_projection {
            self.finalize_declaration_imports();
        }

        let aliases = self.dependency_alias_map();
        let settings = self.package_resolution_settings();
        let mirrorable = self
            .original_index
            .keys()
            .cloned()
            .collect::<FxHashSet<_>>();
        let files = self.virtual_files_sorted();
        let files = files
            .into_iter()
            .filter(|file| full_projection || ambient_importers.contains(&file.original_path))
            .collect::<Vec<_>>();
        // One manifest cache serves every file and validates each manifest
        // once; per-worker caches re-walked every ancestor per rayon split.
        let contexts = {
            let mut package_resolver = crate::PackageRouteResolver::default();
            let _scope = package_resolver.validation_scope();
            files
                .iter()
                .map(|file| {
                    settings
                        .context(
                            &mut package_resolver,
                            &file.original_path,
                            PackageResolutionMode::Contextual,
                        )
                        .0
                })
                .collect::<Vec<_>>()
        };
        let observed =
            std::sync::Mutex::new(super::authored_vue_fallbacks::AmbientBindings::default());
        // Files rewrite independently once their contexts are known.
        let rewrites = files
            .into_par_iter()
            .zip(contexts)
            .map(|(file, context)| {
                let source = self.module_source(file).or_else(|| {
                    ambient_importers.contains(&file.original_path).then(|| {
                        file.source_map
                            .import_map
                            .pre_rewrite_text(&file.content)
                            .map_or(Cow::Borrowed(file.content.as_str()), |source| {
                                Cow::Owned(source.into())
                            })
                    })
                })?;
                let preserved = RefCell::new(FxHashSet::default());
                let ambient_bindings = ambient.get(&file.original_path);
                let resolver = |specifier: &str, mode| {
                    if ambient_bindings.is_some_and(|bindings| bindings.contains(specifier)) {
                        preserved.borrow_mut().insert(specifier.into());
                        return Some(specifier.to_owned());
                    }
                    let path =
                        self.resolve_file_dependency(file, specifier, &aliases, authored_vue_ts);
                    let target = path.as_ref().and_then(|path| {
                        self.find_by_original(&vize_carton::path::canonicalize_non_verbatim(path))
                    });
                    if target.is_some_and(is_denied_javascript_sfc) {
                        // The project owns this edge through its authored declaration;
                        // a generated TypeScript projection cannot admit a denied JS module.
                        return Some(specifier.to_owned());
                    }
                    // Native Node ESM still owns invalid extensionless imports.
                    // Projection must not turn an invalid authored edge valid.
                    if requires_explicit_extension(specifier, mode, &context) {
                        return None;
                    }
                    if let Some(path) = path.as_deref()
                        && crate::batch::declaration_path::is_declaration_file(path)
                    {
                        let identity = target.map_or(path, |target| target.virtual_path.as_path());
                        let path = crate::batch::declaration_module_path(identity);
                        return Some(path.to_string_lossy().replace('\\', "/"));
                    }
                    let target = target?;
                    is_lowered_jsx(target)
                        .then(|| target.virtual_path.to_string_lossy().replace('\\', "/"))
                };
                let options = VirtualProjectRewriteOptions {
                    preserve_relative_declarations: self.is_package_route_path(&file.original_path)
                        || self.session_scripts,
                    mirrorable_project_files: Some(&mirrorable),
                    alias_rewrite_policy: Some(self.alias_rewrite_policy()),
                    module_resolver: Some(&resolver),
                };
                let source_type = super::build::source_type_for_path(&file.virtual_path)?;
                let roots = (self.project_root.as_path(), self.virtual_root.as_path());
                // Replay the registration's parse when it read these exact bytes.
                let syntax = RewriteSyntaxMode::Reuse(
                    self.source_artifacts
                        .get(&file.original_path)
                        .and_then(|artifacts| artifacts.rewrite_syntax.as_ref()),
                );
                let SyntaxRewrite {
                    result: rewritten,
                    stars,
                    ..
                } = if file.source_map.sfc_map.is_some() {
                    self.rewriter
                        .rewrite_generated_for_virtual_project_with_captured_stars(
                            &source,
                            source_type,
                            roots,
                            file.original_path.parent(),
                            options,
                            syntax,
                        )
                } else {
                    self.rewriter
                        .rewrite_for_virtual_project_with_captured_stars(
                            &source,
                            source_type,
                            roots,
                            file.original_path.parent(),
                            options,
                            syntax,
                        )
                };
                let rewritten = apply_captured_vue_stars(
                    &rewritten.code,
                    &rewritten.source_map,
                    &stars,
                    |specifier, projected, _mode| {
                        self.known_vue_star_target(file, specifier, projected)
                    },
                );
                let preserved = preserved.into_inner();
                if !preserved.is_empty() {
                    observed
                        .lock()
                        .unwrap_or_else(std::sync::PoisonError::into_inner)
                        .insert(file.original_path.clone(), preserved);
                }
                Some((file.virtual_path.clone(), rewritten))
            })
            .collect::<Vec<_>>();
        self.authored_vue_ambient_bindings = observed
            .into_inner()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        for (path, rewritten) in rewrites.into_iter().flatten() {
            if self
                .virtual_files
                .get(&path)
                .is_some_and(|file| file.content != rewritten.code)
            {
                self.incremental_materialized_candidates
                    .insert(path.clone());
            }
            self.replace_virtual_content(&path, rewritten.code, rewritten.source_map);
        }
    }

    /// A declaration can be registered before a referenced declaration has
    /// entered the mirror. Resolve its imports again once the graph is complete
    /// so an authored path and its mirrored path cannot load the same ambient
    /// module twice.
    fn finalize_declaration_imports(&mut self) {
        let mirrorable = self
            .original_index
            .keys()
            .map(|path| vize_carton::path::canonicalize_non_verbatim(path))
            .collect::<FxHashSet<_>>();
        let rewrites = self
            .virtual_files_sorted()
            .into_iter()
            .filter(|file| {
                self.source_artifacts
                    .get(&file.original_path)
                    .is_some_and(|owner| owner.star_projection.is_some())
                    || file
                        .original_path
                        .file_name()
                        .and_then(|name| name.to_str())
                        .is_some_and(|name| {
                            name.ends_with(".d.ts")
                                || name.ends_with(".d.mts")
                                || name.ends_with(".d.cts")
                        })
            })
            .filter_map(|file| {
                let declaration =
                    crate::batch::declaration_path::is_declaration_file(&file.original_path);
                if !declaration {
                    let base = self
                        .source_artifacts
                        .get(&file.original_path)?
                        .star_projection
                        .as_ref()?;
                    let rewritten = apply_captured_vue_stars(
                        &base.code,
                        &base.source_map,
                        &base.stars,
                        |specifier, projected, _mode| {
                            self.known_vue_star_target(file, specifier, projected)
                        },
                    );
                    return Some((file.virtual_path.clone(), rewritten));
                }
                let source = self.original_content_for_virtual(&file.virtual_path)?;
                if !crate::batch::import_rewriter::source_may_contain_relative_specifier(source) {
                    return None;
                }
                let source_type = super::build::source_type_for_path(&file.virtual_path)?;
                let roots = (self.project_root.as_path(), self.virtual_root.as_path());
                let SyntaxRewrite {
                    result: rewritten,
                    stars,
                    ..
                } = self
                    .rewriter
                    .rewrite_for_virtual_project_with_captured_stars(
                        source,
                        source_type,
                        roots,
                        file.original_path.parent(),
                        VirtualProjectRewriteOptions {
                            preserve_relative_declarations: self
                                .is_package_route_path(&file.original_path)
                                || self.session_scripts,
                            mirrorable_project_files: Some(&mirrorable),
                            alias_rewrite_policy: Some(self.alias_rewrite_policy()),
                            module_resolver: None,
                        },
                        RewriteSyntaxMode::Reuse(
                            self.source_artifacts
                                .get(&file.original_path)
                                .and_then(|artifacts| artifacts.rewrite_syntax.as_ref()),
                        ),
                    );
                let rewritten = apply_captured_vue_stars(
                    &rewritten.code,
                    &rewritten.source_map,
                    &stars,
                    |specifier, projected, _mode| {
                        self.known_vue_star_target(file, specifier, projected)
                    },
                );
                Some((file.virtual_path.clone(), rewritten))
            })
            .collect::<Vec<_>>();
        for (path, rewritten) in rewrites {
            if self
                .virtual_files
                .get(&path)
                .is_some_and(|file| file.content != rewritten.code)
            {
                self.incremental_materialized_candidates
                    .insert(path.clone());
            }
            self.replace_virtual_content(&path, rewritten.code, rewritten.source_map);
        }
    }
}

impl VirtualProject {
    /// The registered JavaScript SFC `specifier` names from `importer`, when
    /// the project's options keep its module out of the program.
    pub(crate) fn denied_javascript_import(
        &self,
        importer: &Path,
        specifier: &str,
    ) -> Option<&Path> {
        let importer = self.find_by_original(importer)?;
        let path =
            self.resolve_file_dependency(importer, specifier, &self.dependency_alias_map(), true)?;
        let target = self.find_by_original(&vize_carton::path::canonicalize_non_verbatim(&path))?;
        is_denied_javascript_sfc(target).then_some(target.original_path.as_path())
    }
}

fn is_denied_javascript_sfc(file: &VirtualFile) -> bool {
    file.source_map.sfc_map.is_some()
        && file
            .original_path
            .extension()
            .is_some_and(|extension| extension == "vue")
        && is_javascript_projection_path(&file.virtual_path)
}

pub(super) fn is_javascript_projection_path(path: &Path) -> bool {
    path.file_name()
        .and_then(|name| name.to_str())
        .is_some_and(|name| {
            name.ends_with(".vue.__vize_javascript__.ts")
                || name.ends_with(".vue.__vize_javascript__.tsx")
        })
}

fn is_lowered_jsx(file: &VirtualFile) -> bool {
    file.source_map.sfc_map.is_some()
        && file
            .original_path
            .extension()
            .is_some_and(|extension| extension == "jsx" || extension == "tsx")
}

fn requires_explicit_extension(
    specifier: &str,
    mode: PackageResolutionMode,
    context: &PackageResolutionContext,
) -> bool {
    let mode = if mode == PackageResolutionMode::Contextual {
        context.mode
    } else {
        mode
    };
    mode == PackageResolutionMode::Import
        && context
            .module_resolution
            .as_deref()
            .is_some_and(|resolution| {
                matches!(resolution, "node16" | "node18" | "node20" | "nodenext")
            })
        && (specifier.starts_with("./") || specifier.starts_with("../"))
        && Path::new(specifier)
            .extension()
            .and_then(|extension| extension.to_str())
            .is_none_or(|extension| {
                !matches!(
                    extension,
                    "js" | "jsx" | "mjs" | "cjs" | "ts" | "tsx" | "mts" | "cts"
                )
            })
}

#[cfg(test)]
mod rewrite_syntax_tests;
