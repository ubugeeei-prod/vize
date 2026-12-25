mod alias_rewrite_policy;
mod base_url;
pub(super) use vize_typechecker_config::compiler_inputs;
pub(super) mod compiler_options;
mod compiler_snapshot;
pub use compiler_options::UnresolvedExtends;
pub use compiler_snapshot::{
    CompilerConfigurationAttempt, CompilerConfigurationSnapshot, ConfigurationObservations,
};
mod config_anchor;
pub use vize_typechecker_config::{CompilerOptionsSnapshot, snapshot_tsconfig_compiler_options};
mod control_alias;
mod native_options;
mod path_rebase;
pub use references::{
    TsconfigOwnershipCache, TsconfigOwnershipOptions, TsconfigOwnershipSnapshot,
    TsconfigSourceKind, TsconfigWildcard, TsconfigWildcardUsage,
};
pub(super) use vize_typechecker_config::references;
mod jsx_files;
mod literal_roots;
mod program_root_order;
pub(super) use program_root_order::AmbientOrder;
mod remap;
mod vue_alias;
pub(in crate::batch::virtual_project) mod vue_compiler_options;
pub use vue_compiler_options::{
    snapshot_tsconfig_vue_compiler_options, snapshot_tsconfig_vue_target,
};

use jsx_files::compiler_option_enabled;
use std::path::{Path, PathBuf};

use serde_json::{Map, Value};
use vize_carton::{String as CompactString, ToCompactString, cstr};

use crate::batch::SourceFilePolicy;
use crate::batch::error::CorsaResult;

use super::VirtualProject;
use native_options::normalize_native_removed_options;

const PATH_SENSITIVE_COMPILER_OPTIONS: &[&str] = &[
    "baseUrl",
    "paths",
    "rootDir",
    "rootDirs",
    "outDir",
    "declarationDir",
    "typeRoots",
    "tsBuildInfoFile",
];

/// Options that only add diagnostics and never change a type or an emitted
/// declaration. The check program reports them against the authored source,
/// and declarations are emitted only after it reports nothing, so the
/// emit-only program turns them off: Canon's generated scaffolding must not
/// fail an emit the check already accepted.
const DIAGNOSTIC_ONLY_COMPILER_OPTIONS: &[(&str, bool)] = &[
    ("noUnusedLocals", false),
    ("noUnusedParameters", false),
    ("noImplicitReturns", false),
    ("noFallthroughCasesInSwitch", false),
    ("noPropertyAccessFromIndexSignature", false),
    ("noImplicitOverride", false),
    ("allowUnreachableCode", true),
    ("allowUnusedLabels", true),
];

impl VirtualProject {
    /// The current member's generated package probes require arbitrary extensions.
    /// Inherited union requirements are passed separately and never become owned facts.
    pub fn requires_arbitrary_extensions(&self) -> bool {
        self.package_routes
            .values()
            .any(|binding| binding.route.is_some())
    }

    pub(crate) fn tsconfig_preserves_unused_diagnostics(&self) -> bool {
        self.preserve_unused_diagnostics
    }

    /// Re-read the compiler options that decide which generated reads
    /// TypeScript reports, from one load of the tsconfig chain.
    pub(super) fn refresh_tsconfig_diagnostic_options(&mut self) {
        let compiler_options = self
            .resolved_tsconfig_path()
            .and_then(|path| self.load_compiler_options(Some(path.as_path())).ok());
        let enabled = |name: &str| {
            compiler_options
                .as_ref()
                .is_some_and(|options| compiler_option_enabled(options, name))
        };
        let preserves_symlinks = enabled("preserveSymlinks");
        self.preserve_unused_diagnostics =
            enabled("noUnusedLocals") || enabled("noUnusedParameters");
        self.package_placement
            .set_preserves_symlinks(preserves_symlinks);
        self.virtual_ts_check_options
            .no_property_access_from_index_signature =
            enabled("noPropertyAccessFromIndexSignature");
    }

    pub(super) fn write_tsconfig_file(
        &self,
        path: &Path,
        out_dir: Option<&Path>,
        declaration_map: bool,
    ) -> CorsaResult<()> {
        self.write_tsconfig_file_with_includes(path, out_dir, declaration_map, None, false, false)
    }

    /// Write a shard config including only its virtual paths and shared stubs.
    pub(crate) fn write_shard_tsconfig(
        &self,
        shard_index: usize,
        include_virtual_paths: &[&Path],
    ) -> CorsaResult<PathBuf> {
        let config_path = self
            .generated_tsconfig_path()
            .with_file_name(cstr!("tsconfig.shard{shard_index}.json").as_str());
        self.write_literal_tsconfig_file(&config_path, Some(include_virtual_paths))?;
        Ok(config_path)
    }

    /// Write the check config of a one-shot CLI run, naming its roots in
    /// `files` where that selects the same program (see `literal_roots`).
    /// Only a fully materialized mirror that nothing edits before the run
    /// may list its roots literally: a later delta would leave a `files`
    /// entry that `include` tolerates going missing.
    pub(super) fn write_literal_tsconfig_file(
        &self,
        path: &Path,
        include_virtual_paths: Option<&[&Path]>,
    ) -> CorsaResult<()> {
        let mut tsconfig =
            self.generate_tsconfig_value(None, false, include_virtual_paths, false, false, true)?;
        self.write_generated_config(path, &mut tsconfig)
    }

    pub(super) fn write_tsconfig_file_with_includes(
        &self,
        path: &Path,
        out_dir: Option<&Path>,
        declaration_map: bool,
        include_virtual_paths: Option<&[&Path]>,
        preserved_arbitrary_extensions: bool,
        mirror_layout: bool,
    ) -> CorsaResult<()> {
        let mut tsconfig = self.generate_tsconfig_value(
            out_dir,
            declaration_map,
            include_virtual_paths,
            preserved_arbitrary_extensions,
            mirror_layout,
            false,
        )?;
        self.write_generated_config(path, &mut tsconfig)
    }

    fn generate_tsconfig_value(
        &self,
        out_dir: Option<&Path>,
        declaration_map: bool,
        include_virtual_paths: Option<&[&Path]>,
        preserved_arbitrary_extensions: bool,
        mirror_layout: bool,
        literal_roots: bool,
    ) -> CorsaResult<Value> {
        let mut config = Map::new();
        let original_tsconfig = self.resolved_tsconfig_path();

        // Flatten the effective compiler options instead of `extends`-ing the
        // user's tsconfig, so Corsa does not re-parse the source chain or inherit
        // real-tree `files`/`include` entries into the virtual program.
        let flattened = self.load_compiler_options_flattened(original_tsconfig.as_deref())?;
        let mut compiler_options = flattened.options;
        vize_typechecker_config::anchor_relative_types(
            &mut compiler_options,
            original_tsconfig.as_deref(),
            |original| {
                self.find_by_original(original)
                    .map(|file| file.virtual_path.clone())
            },
        );

        // Capture the original path-alias map and type roots before stripping
        // path-sensitive options, so they can be re-anchored into the virtual
        // mirror below. A declared `baseUrl` becomes a synthesized `"*"` alias
        // so bare specifiers keep resolving after the option itself is
        // stripped (#3886).
        let mut original_paths = compiler_options
            .get("paths")
            .and_then(Value::as_object)
            .cloned()
            .unwrap_or_default();
        base_url::insert_wildcard_alias(&mut original_paths, flattened.base_url.as_deref());
        let original_type_roots = compiler_options
            .get("typeRoots")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        let original_root_dir = compiler_options
            .get("rootDir")
            .and_then(Value::as_str)
            .map(|root_dir| root_dir.to_compact_string());

        for option in PATH_SENSITIVE_COMPILER_OPTIONS {
            compiler_options.remove(*option);
        }
        // The mirror owns only virtual/support files; `composite` would make
        // normal imports look like project-build membership errors (TS6307).
        compiler_options.remove("composite");
        super::option_probe::normalize_import_emit_mode(&mut compiler_options, || {
            super::option_probe::installed_typescript_major(&self.project_root)
        });
        normalize_native_removed_options(&mut compiler_options);
        if self.requires_arbitrary_extensions() || preserved_arbitrary_extensions {
            compiler_options.insert("allowArbitraryExtensions".into(), Value::Bool(true));
        }
        if self.needs_vue_jsx_compiler_options() {
            compiler_options
                .entry("jsx")
                .or_insert_with(|| Value::String("preserve".into()));
            // The SFC projection references vue/jsx for the global namespace.
            // Inventing jsxImportSource switches to a different JSX namespace
            // and discards the project's ElementChildrenAttribute augmentation.
        }

        // Re-anchor tsconfig `paths` into the virtual mirror. Without this the
        // aliases inherited via `extends` resolve against the real source tree,
        // where `.vue` files only match the ambient `*.vue` stub (default export
        // only) and named re-exports surface as false `TS2614`. Each alias
        // target gets a mirror candidate first (so the generated `.vue.ts`
        // modules win) and the real-tree path as a fallback (so aliases to files
        // outside the checked set keep resolving).
        let remapped_paths = if original_paths.is_empty() {
            Map::new()
        } else {
            self.remap_paths(&original_paths)
        };
        if !remapped_paths.is_empty() {
            compiler_options.insert("paths".into(), Value::Object(remapped_paths));
        }

        // Re-anchor custom `typeRoots` the same way: list the mirror copy and
        // the real-tree directory. TypeScript scans every listed root and
        // skips missing directories, so `types: [...]` entries served by a
        // custom root keep resolving instead of raising a false TS2688 that
        // only exists inside the mirror.
        if !original_type_roots.is_empty() {
            compiler_options.insert(
                "typeRoots".into(),
                Value::Array(self.remap_dir_entries(&original_type_roots)),
            );
        }

        if let Some(out_dir) = out_dir {
            // Declaration inputs import Canon's generated `.vue.ts` and
            // `.vue.tsx` routes. The check config preserves the authored
            // policy so TS5097 remains reportable, while this emit-only
            // config must accept Canon's own extensions.
            compiler_options.insert("allowImportingTsExtensions".into(), Value::Bool(true));
            compiler_options.insert("noEmit".into(), Value::Bool(false));
            compiler_options.insert("declaration".into(), Value::Bool(true));
            compiler_options.insert("emitDeclarationOnly".into(), Value::Bool(true));
            compiler_options.insert("declarationMap".into(), Value::Bool(declaration_map));
            for (option, value) in DIAGNOSTIC_ONLY_COMPILER_OPTIONS {
                compiler_options.insert((*option).into(), Value::Bool(*value));
            }
            if mirror_layout {
                // Another program of this check mirrors the outputs in place
                // of the sources: no checking, and `out_dir` repeats the
                // mirror's own layout so every path maps back one to one.
                compiler_options.insert("noCheck".into(), Value::Bool(true));
            }
            // Honor a configured `rootDir` (see [`path_rebase`]) and fall back
            // to inference when nothing is configured.
            let desired_root_dir = if mirror_layout {
                self.virtual_root.clone()
            } else {
                path_rebase::root_dir_into_mirror(
                    &self.project_root,
                    &self.virtual_root,
                    original_root_dir.as_deref(),
                )
                .unwrap_or_else(|| self.common_virtual_source_dir())
            };
            // A workspace-package source is part of the declaration program so
            // its public type can flow into the caller's output, but it is not
            // one of the caller-selected declaration roots. TypeScript still
            // applies TS6059 to imported files, so temporarily widen rootDir
            // when such an inferred source sits outside the configured root.
            // The output finalizer restores the configured layout and removes
            // declarations for those inferred dependencies after emit.
            let has_inferred_source_outside_root = !mirror_layout
                && self.virtual_files.values().any(|file| {
                    let original = self.source_identity(&file.original_path);
                    !self.is_declaration_root(&original)
                        && !file.virtual_path.starts_with(&desired_root_dir)
                });
            let root_dir = if has_inferred_source_outside_root {
                self.common_virtual_source_dir()
            } else {
                desired_root_dir
            };
            compiler_options.insert(
                "rootDir".into(),
                Value::String(root_dir.to_string_lossy().into_owned()),
            );
            compiler_options.insert(
                "outDir".into(),
                Value::String(out_dir.to_string_lossy().into_owned()),
            );
        } else {
            compiler_options.remove("declaration");
            compiler_options.remove("emitDeclarationOnly");
            compiler_options.remove("declarationMap");
            compiler_options.remove("outDir");
            compiler_options.insert("noEmit".into(), Value::Bool(true));
        }

        let include_js =
            SourceFilePolicy::from_compiler_options(&compiler_options).allows_javascript();
        config.insert("compilerOptions".into(), Value::Object(compiler_options));
        let roots = self.include_paths(include_virtual_paths, include_js);
        let literal = literal_roots
            && literal_roots::files_select_include_roots(&self.virtual_root, &roots, include_js);
        let roots = Value::Array(
            roots
                .into_iter()
                .map(|path| Value::String(path.into()))
                .collect(),
        );
        if literal {
            config.insert("files".into(), roots);
        } else {
            config.insert("include".into(), roots);
            config.insert("exclude".into(), Value::Array(Vec::new()));
        }

        Ok(Value::Object(config))
    }

    pub(super) fn configured_declaration_root_dir(&self) -> CorsaResult<Option<PathBuf>> {
        let original_tsconfig = self.resolved_tsconfig_path();
        let flattened = self.load_compiler_options_flattened(original_tsconfig.as_deref())?;
        Ok(path_rebase::root_dir_into_mirror(
            &self.project_root,
            &self.virtual_root,
            flattened.options.get("rootDir").and_then(Value::as_str),
        ))
    }

    pub(super) fn needs_vue_jsx_compiler_options(&self) -> bool {
        jsx_files::needs_vue_jsx_compiler_options(self)
    }

    /// In-project roots, diagnosed scripts, and out-of-root `.d.ts` roots join
    /// `include` (#7217, #5629). An out-of-root script stays out (`TS2451`).
    pub(crate) fn virtual_file_is_program_member(&self, file: &super::VirtualFile) -> bool {
        // Registration already resolved the source; include lists and shard
        // plans ask again for every file.
        let original = self
            .source_artifacts
            .get(&file.original_path)
            .filter(|artifacts| !artifacts.canonical_original.as_os_str().is_empty())
            .map_or_else(
                || std::borrow::Cow::Owned(self.source_identity(&file.original_path)),
                |artifacts| std::borrow::Cow::Borrowed(artifacts.canonical_original.as_path()),
            );
        let declaration = vize_typechecker_config::paths::is_declaration_file(&original);
        if !declaration && !original.starts_with(&self.project_root) {
            return false;
        }
        self.is_declaration_root(&original)
            || (self
                .source_file_policy()
                .accepts_diagnostic_input(&file.virtual_path)
                && !declaration)
    }

    pub(super) fn include_paths(
        &self,
        paths: Option<&[&Path]>,
        include_js: bool,
    ) -> Vec<CompactString> {
        let relative = |path: &Path| {
            path.strip_prefix(&self.virtual_root)
                .ok()
                .map(|path| path.to_string_lossy().to_compact_string())
        };
        let mut includes: Vec<_> = match paths {
            Some(paths) => paths.iter().filter_map(|path| relative(path)).collect(),
            None => self
                .virtual_files
                .values()
                .filter(|file| self.virtual_file_is_program_member(file))
                .filter_map(|file| relative(&file.virtual_path))
                .collect(),
        };
        if paths.is_none() {
            includes.extend(self.package_shadow_files.iter().filter_map(
                |(materialized_path, canonical_path)| {
                    let file = self.virtual_files.get(canonical_path)?;
                    self.virtual_file_is_program_member(file)
                        .then(|| relative(materialized_path))
                        .flatten()
                },
            ));
        }
        if include_js {
            includes.extend(self.javascript_passthrough_files().filter_map(relative));
        }
        if paths.is_none() {
            includes.extend(
                self.foreign_declaration_files
                    .iter()
                    .filter_map(|path| relative(path)),
            );
        }
        self.push_stub_include_paths(&mut includes);
        if self.uses_shared_helpers() {
            includes.push(self.shared_helpers_include());
        }
        includes.sort();
        includes.dedup();
        self.order_program_root_includes(&mut includes);
        includes
    }
}
