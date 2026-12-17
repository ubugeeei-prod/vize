//! A file-relative triple-slash types entry is relative to the declaring
//! file, not a package name to look up from the project tsconfig.

use std::path::{Path, PathBuf};

use vize_canon::batch::TsconfigSourceKind;
use vize_canon::{PackageResolutionMode, PackageRouteResolver};
use vize_l0::{FxHashMap, FxHashSet, String, cstr};

use super::super::super::imports_aliases::PathAliasResolver;
use super::super::type_references::{reference_directive_lines, reference_types_attribute};
use super::{
    NODE_MODULES_DIR, TsconfigInputCache, is_declaration_file, normalize_input_path,
    path_has_component,
};

/// The ambient collector adds declaration files to its program explicitly,
/// so it must not add extensionless declarations rejected by Node ESM.
#[derive(Default)]
pub(super) struct Resolution<'a> {
    config: Option<(&'a Path, &'a mut TsconfigInputCache)>,
    aliases: FxHashMap<PathBuf, PathAliasResolver>,
    packages: PackageRouteResolver,
}

impl<'a> Resolution<'a> {
    pub(super) fn new(path: Option<&'a Path>, cache: &'a mut TsconfigInputCache) -> Self {
        Self {
            config: path.map(|path| (path, cache)),
            ..Self::default()
        }
    }

    pub(super) fn resolve(
        &mut self,
        declaring: &Path,
        content: &str,
        project_root: Option<&Path>,
    ) -> Vec<PathBuf> {
        reference_directive_lines(content)
            .filter_map(|line| self.resolve_line(declaring, line, project_root))
            .collect()
    }

    fn resolve_line(
        &mut self,
        declaring: &Path,
        line: &str,
        project_root: Option<&Path>,
    ) -> Option<PathBuf> {
        let reference = reference_types_attribute(line)?;
        if !is_file_relative(reference) {
            return None;
        }
        declaration(declaring.parent()?, reference, project_root, || {
            self.allows_extensionless(declaring, resolution_mode(line))
        })
    }

    fn allows_extensionless(&mut self, declaring: &Path, mode: Option<&str>) -> bool {
        let Some((config, cache)) = &mut self.config else {
            return true;
        };
        let effective = cache.effective_config_for_normalized_source(
            config,
            declaring,
            TsconfigSourceKind::Typed,
        );
        let aliases = self
            .aliases
            .entry(effective)
            .or_insert_with_key(|config| PathAliasResolver::from_tsconfig(Some(config)));
        let mode = mode
            .and_then(PackageResolutionMode::from_explicit_attribute)
            .unwrap_or(PackageResolutionMode::Contextual);
        let (context, _) = aliases.package_resolution_context(&mut self.packages, declaring, mode);
        !(context.mode == PackageResolutionMode::Import
            && matches!(
                context.module_resolution.as_deref(),
                Some("node16" | "node18" | "node20" | "nodenext")
            ))
    }
}

fn resolution_mode(line: &str) -> Option<&str> {
    let (_, mode) = line.split_once("resolution-mode")?;
    let value = mode.trim_start().strip_prefix('=')?.trim_start();
    match value.as_bytes().first()? {
        b'"' => value.get(1..)?.split_once('"').map(|(value, _)| value),
        b'\'' => value.get(1..)?.split_once('\'').map(|(value, _)| value),
        _ => None,
    }
}

fn is_file_relative(reference: &str) -> bool {
    ["./", "../", ".\\", "..\\"]
        .iter()
        .any(|prefix| reference.starts_with(prefix))
}

fn declaration(
    base: &Path,
    reference: &str,
    project_root: Option<&Path>,
    allows_extensionless: impl FnOnce() -> bool,
) -> Option<PathBuf> {
    // TypeScript reads both separator spellings on every host. A trailing
    // separator is a directory request, not the stem of a declaration file.
    if reference.ends_with(['/', '\\']) {
        return None;
    }
    let spelled = if reference.contains('\\') {
        base.join(reference.replace('\\', "/"))
    } else {
        base.join(reference)
    };
    // An extensionless type reference probes .d.ts (not .d.mts or .d.cts).
    // Resolve declaration file entries only: a directory/package can have its
    // own resolution rules and is not necessarily backed by an index.d.ts.
    let explicit = is_declaration_file(&spelled);
    let file = match (explicit, spelled.extension()) {
        (true, _) => spelled,
        (false, None) => spelled.with_added_extension("d.ts"),
        (false, Some(_)) => return None,
    };
    if !file.is_file() {
        return None;
    }
    if !explicit && !allows_extensionless() {
        return None;
    }
    let resolved = normalize_input_path(&file);
    // Installed dependencies may live above a package tsconfig in a monorepo.
    // A symlink alone must not turn a local file into an installed one.
    (project_root.is_none_or(|root| resolved.starts_with(root))
        || (path_has_component(&file, NODE_MODULES_DIR)
            && path_has_component(&resolved, NODE_MODULES_DIR)))
    .then_some(resolved)
}

/// Leave installed modules at their authored locations. Mirroring the leaf
/// declaration by itself loses its own package scope and sibling dependencies.
/// An import from the declaring file lets the native program resolve both.
pub(super) fn import_specifier(path: &Path) -> Option<std::string::String> {
    path_has_component(path, NODE_MODULES_DIR)
        .then_some(path.to_str()?)
        .map(|path| path.replace('\\', "/"))
}

pub(crate) fn collect_installed_type_references(
    files: &[PathBuf],
    project_root: &Path,
    tsconfig_path: Option<&Path>,
    overrides: &mut FxHashMap<PathBuf, String>,
) -> Vec<String> {
    let mut cache = TsconfigInputCache::default();
    let mut resolver = Resolution::new(tsconfig_path, &mut cache);
    let project_root = normalize_input_path(project_root);
    let roots = files.iter().collect::<FxHashSet<_>>();
    let mut imports = FxHashSet::default();
    let mut stubs = Vec::new();
    for path in files.iter().filter(|path| is_declaration_file(path)) {
        let source = match overrides.get(path) {
            Some(source) => source.clone(),
            None => match crate::commands::read_scope::read_to_string(path) {
                Ok(source) => source.into(),
                Err(_) => continue,
            },
        };
        if !source.contains("<reference") {
            continue;
        }
        let mut replaced = Vec::new();
        let mut offset = 0;
        for line in source.split_inclusive('\n') {
            let start = offset;
            offset += line.len();
            let Some(reference) = resolver.resolve_line(path, line, Some(&project_root)) else {
                continue;
            };
            // An independently configured or imported declaration already has
            // a program identity; adding the original would load it twice.
            if roots.contains(&reference) {
                continue;
            }
            let Some(specifier) = import_specifier(&reference) else {
                continue;
            };
            let Ok(literal) = serde_json::to_string(&specifier) else {
                continue;
            };
            if imports.insert(reference) {
                stubs.push(cstr!("// @vize-module-augmentation\nimport {literal};"));
            }
            replaced.push(start..start + line.trim_end_matches(['\r', '\n']).len());
        }
        if !replaced.is_empty() {
            // Keep the declaration's script/module classification and source
            // offsets; remove only mirrored directives that the stub fulfills.
            let mut sanitized = source;
            for range in replaced {
                sanitized.replace_range(range.clone(), &" ".repeat(range.len()));
            }
            overrides.insert(path.clone(), sanitized);
        }
    }
    stubs
}
