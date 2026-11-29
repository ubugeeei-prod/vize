//! Ambient declaration collection for partial `vize check` runs.

use std::{
    fs,
    path::{Path, PathBuf},
};

use vize_l0::FxHashSet;

use super::NODE_MODULES_DIR;
use super::collect_default_check_files_inner;
use super::glob::normalize_input_path;
use super::loader::TsconfigInputCache;
use super::matching::{is_nuxt_import_manifest_path, path_has_component};
use super::type_references::{
    DeclarationContents, TypeReferenceContext, collect_tsconfig_type_packages, reference_attribute,
    reference_directive_lines, resolve_type_package_declaration_files,
    resolve_type_reference_declaration_files_reading,
    resolve_type_reference_declaration_files_with_mode_reading,
};

mod augmentation_imports;
mod content_mapper;
mod graph;
mod realpaths;
mod top_level;

pub(crate) use augmentation_imports::AugmentationImports;

pub(crate) use content_mapper::{
    collect_content_mapper_ambient_declarations, collect_selected_nuxt_import_manifests,
};
pub(crate) use graph::{
    DeclarationReference, InstalledDeclarationGraph, collect_declaration_reference_graph,
    collect_installed_declaration_reference_graph_reading,
};
use realpaths::ReferenceRealpaths;
use top_level::has_top_level_import_or_export;

/// Collect ambient declaration files that belong to the tsconfig
/// "program" so their global types stay in scope when only a subset of files is
/// checked explicitly (e.g. `vize check src/App.vue`).
///
/// Ambient declarations (`declare global`, top-level `declare const`) are not
/// pulled in by imports, so the explicit-path collector drops them and `tsgo`
/// then reports false `TS2304` errors for genuinely global names. This mirrors
/// `tsc`, which always loads the declaration files matched by `files`/`include`
/// regardless of which entry files are requested.
///
/// Project shims such as `declare module "~icons/foo"` and Nuxt's generated
/// `.nuxt/nuxt.d.ts` are part of that program even though they are not imported
/// by the checked file. Only unsafe bare Vue package shims without top-level
/// import/export are excluded, because those replace the real package instead
/// of augmenting it.
pub(crate) fn collect_ambient_declaration_files(
    project_root: &Path,
    tsconfig_path: Option<&Path>,
    cache: &mut TsconfigInputCache,
) -> Vec<PathBuf> {
    let project_root = normalize_input_path(project_root);
    let mut files =
        collect_default_check_files_inner(&project_root, tsconfig_path, true, false, cache);
    let mut contents = DeclarationContents::default();
    let explicit_type_declarations = collect_tsconfig_type_declaration_files_reading(
        &project_root,
        tsconfig_path,
        &mut contents,
    );
    files.extend(explicit_type_declarations.iter().cloned());
    collect_ambient_declaration_files_from(
        project_root,
        files,
        explicit_type_declarations,
        contents,
        tsconfig_path,
        None,
    )
}

pub(crate) fn collect_hidden_ambient_declaration_files(
    project_root: &Path,
    tsconfig_path: Option<&Path>,
    cache: &mut TsconfigInputCache,
) -> Vec<PathBuf> {
    let project_root = normalize_input_path(project_root);
    let visible =
        collect_default_check_files_inner(&project_root, tsconfig_path, false, false, cache)
            .into_iter()
            .collect::<FxHashSet<_>>();
    let files = collect_default_check_files_inner(&project_root, tsconfig_path, true, false, cache);
    let mut contents = DeclarationContents::default();
    let explicit_type_declarations = collect_tsconfig_type_declaration_files_reading(
        &project_root,
        tsconfig_path,
        &mut contents,
    );
    collect_ambient_declaration_files_from(
        project_root,
        files,
        explicit_type_declarations,
        contents,
        tsconfig_path,
        Some(&visible),
    )
    .into_iter()
    .filter(|path| !visible.contains(path))
    .collect()
}

fn collect_ambient_declaration_files_from(
    project_root: PathBuf,
    mut files: Vec<PathBuf>,
    explicit_type_declarations: Vec<PathBuf>,
    mut contents: DeclarationContents,
    tsconfig_path: Option<&Path>,
    visible_files: Option<&FxHashSet<PathBuf>>,
) -> Vec<PathBuf> {
    let reference_context = TypeReferenceContext::new(&project_root, tsconfig_path);
    let configured_file_count = files.len();
    let explicit_type_declarations = explicit_type_declarations
        .into_iter()
        .collect::<FxHashSet<_>>();
    let mut seen = files.iter().cloned().collect::<FxHashSet<_>>();
    let mut realpaths = ReferenceRealpaths::default();
    let augmentation_imports = AugmentationImports::default();
    for path in &explicit_type_declarations {
        if seen.insert(path.clone()) {
            files.push(path.clone());
        }
    }

    let mut declarations = Vec::new();
    let mut hidden_reference_roots = Vec::new();
    let mut index = 0;
    while let Some(path) = files.get(index).cloned() {
        let is_configured_file = index < configured_file_count;
        index += 1;
        let Some(content) = contents
            .remove(&path)
            .or_else(|| fs::read_to_string(&path).ok())
        else {
            continue;
        };
        if !is_declaration_file(&path) {
            // A hidden run drops visible sources from its result, so their
            // imports are not probed.
            if is_module_source(&path, &content)
                && (declares_augmentation(&content)
                    || (visible_files.is_none_or(|visible| !visible.contains(&path))
                        && augmentation_imports.source_loads_augmentation(&path, &content)))
            {
                declarations.push(path);
            }
            continue;
        }

        let is_reference_manifest = is_reference_manifest_declaration(&content);
        // Included declarations can themselves reference declarations outside
        // the tsconfig include. A hidden configured path-reference manifest
        // owns that graph even though it has no ambient declarations itself.
        // Preserve the root at the end, matching the historical output order,
        // so Canon follows missing references and keeps TS6053 visible.
        if is_configured_file
            && visible_files.is_some_and(|visible| !visible.contains(&path))
            && is_reference_manifest
            && reference_directive_lines(&content)
                .any(|line| reference_path_attribute(line).is_some())
        {
            hidden_reference_roots.push(path.clone());
        }

        for referenced in reference_path_declaration_files(
            &path,
            &content,
            Some(&project_root),
            false,
            &mut realpaths,
            |_, _| {},
        ) {
            if seen.insert(referenced.clone()) {
                files.push(referenced);
            }
        }
        for referenced in reference_type_declaration_files(
            &path,
            &content,
            &mut contents,
            &reference_context,
            |_, _, _| {},
        ) {
            if seen.insert(referenced.clone()) {
                files.push(referenced);
            }
        }

        if !is_nuxt_import_manifest_path(&path)
            && !declares_shadowing_ambient_module(&content)
            && (explicit_type_declarations.contains(&path)
                || (!is_reference_manifest && contributes_ambient_declarations(&content)))
        {
            declarations.push(path);
        }
    }

    for path in hidden_reference_roots {
        if !declarations.contains(&path) {
            declarations.push(path);
        }
    }
    declarations
}

pub(crate) fn collect_tsconfig_type_declaration_files(
    project_root: &Path,
    tsconfig_path: Option<&Path>,
) -> Vec<PathBuf> {
    let search_start = tsconfig_path.unwrap_or(project_root);
    collect_tsconfig_type_packages(tsconfig_path)
        .into_iter()
        .flat_map(|package| resolve_type_package_declaration_files(search_start, package.as_str()))
        .collect()
}

/// [`collect_tsconfig_type_declaration_files`], keeping in `contents` the text
/// of every declaration the package graph walks read.
pub(crate) fn collect_tsconfig_type_declaration_files_reading(
    project_root: &Path,
    tsconfig_path: Option<&Path>,
    contents: &mut DeclarationContents,
) -> Vec<PathBuf> {
    let search_start = tsconfig_path.unwrap_or(project_root);
    collect_tsconfig_type_packages(tsconfig_path)
        .into_iter()
        .flat_map(|package| {
            resolve_type_reference_declaration_files_reading(
                search_start,
                package.as_str(),
                contents,
            )
        })
        .collect()
}

pub(super) fn is_declaration_file(path: &Path) -> bool {
    path.file_name()
        .and_then(|name| name.to_str())
        .is_some_and(|name| {
            name.ends_with(".d.ts") || name.ends_with(".d.mts") || name.ends_with(".d.cts")
        })
}

/// Returns `true` when a declaration file would replace real Vue package types
/// if loaded as a program root. Project shims such as `declare module "*.css"`
/// and `declare module "~icons/foo"` must still be loaded for explicit checks,
/// while bare ambient `declare module "vue"` files without top-level imports or
/// exports shadow the real package.
pub(crate) fn declares_shadowing_ambient_module(content: &str) -> bool {
    if has_top_level_import_or_export(content) {
        return false;
    }

    ambient_module_specifiers(content)
        .iter()
        .any(|specifier| is_shadowed_vue_package_specifier(specifier))
}

/// A source module the tsconfig selects that augments another module
/// (`declare module 'vue' { interface GlobalComponents }` in misskey's
/// `components/index.ts`), or that imports a plugin entry doing so (an app
/// entry's `import relativeTime from 'dayjs/plugin/relativeTime'`), changes
/// types for every file of the program, as under `tsc -p`, even when nothing
/// checked imports it.
fn is_module_source(path: &Path, content: &str) -> bool {
    path.extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| matches!(extension, "ts" | "mts" | "cts" | "tsx"))
        && has_top_level_import_or_export(content)
}

fn declares_augmentation(content: &str) -> bool {
    contains_declare_scope(content, "declare global")
        || contains_declare_scope(content, "declare module")
}

fn contributes_ambient_declarations(content: &str) -> bool {
    !has_top_level_import_or_export(content)
        || contains_declare_scope(content, "declare global")
        || contains_declare_scope(content, "declare module")
}

fn contains_declare_scope(content: &str, needle: &str) -> bool {
    content.match_indices(&needle).any(|(index, _)| {
        content
            .get(..index)
            .unwrap_or_default()
            .chars()
            .next_back()
            .is_none_or(|ch| !ch.is_alphanumeric() && ch != '_' && ch != '$')
    })
}

fn ambient_module_specifiers(content: &str) -> Vec<std::string::String> {
    const NEEDLE: &str = "declare module";
    let mut specifiers = Vec::new();
    for (index, _) in content.match_indices(NEEDLE) {
        let preceded_by_boundary = content
            .get(..index)
            .unwrap_or_default()
            .chars()
            .next_back()
            .is_none_or(|ch| !ch.is_alphanumeric() && ch != '_' && ch != '$');
        if !preceded_by_boundary {
            continue;
        }
        let mut chars = content
            .get(index + NEEDLE.len()..)
            .unwrap_or_default()
            .chars();
        let Some(quote) = chars.find(|ch| !ch.is_whitespace()) else {
            continue;
        };
        if quote != '"' && quote != '\'' {
            continue;
        }
        let mut specifier = std::string::String::new();
        let mut escaped = false;
        for ch in chars {
            if escaped {
                specifier.push(ch);
                escaped = false;
            } else if ch == '\\' {
                escaped = true;
            } else if ch == quote {
                specifiers.push(specifier);
                break;
            } else {
                specifier.push(ch);
            }
        }
    }
    specifiers
}

fn reference_path_declaration_files(
    path: &Path,
    content: &str,
    project_root: Option<&Path>,
    installed: bool,
    realpaths: &mut ReferenceRealpaths,
    mut record: impl FnMut(&str, &Path),
) -> Vec<PathBuf> {
    let Some(base_dir) = path.parent() else {
        return Vec::new();
    };
    reference_directive_lines(content)
        .filter_map(reference_path_attribute)
        .filter_map(|reference| {
            let spelled = base_dir.join(reference);
            let resolved = realpaths.resolve(&spelled);
            record(reference, &resolved);
            if installed && path_has_component(&spelled, NODE_MODULES_DIR) {
                realpaths.installed.insert(resolved.clone());
            }
            (project_root.is_none_or(|root| resolved.starts_with(root))
                && (installed || !path_has_component(&resolved, NODE_MODULES_DIR))
                && is_declaration_file(&resolved)
                && resolved.is_file())
            .then_some(resolved)
        })
        .collect()
}

fn reference_type_declaration_files(
    path: &Path,
    content: &str,
    contents: &mut DeclarationContents,
    context: &TypeReferenceContext,
    mut record: impl FnMut(&str, Option<&str>, &[PathBuf]),
) -> Vec<PathBuf> {
    let Some(base_dir) = path.parent() else {
        return Vec::new();
    };
    reference_directive_lines(content)
        .filter_map(|line| reference_attribute(line, "types").map(|reference| (line, reference)))
        .flat_map(|(line, reference)| {
            let mode = reference_attribute(line, "resolution-mode");
            let targets = resolve_type_reference_declaration_files_with_mode_reading(
                base_dir, reference, mode, context, contents,
            );
            record(reference, mode, &targets);
            targets
        })
        .collect()
}

fn reference_path_attribute(line: &str) -> Option<&str> {
    reference_attribute(line, "path")
}

fn is_reference_manifest_declaration(content: &str) -> bool {
    let mut has_reference = false;
    for line in content.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        if trimmed.starts_with("///") && trimmed.contains("<reference") {
            has_reference = true;
            continue;
        }
        if matches!(trimmed, "export {}" | "export {};") {
            continue;
        }
        return false;
    }
    has_reference
}

fn is_shadowed_vue_package_specifier(specifier: &str) -> bool {
    matches!(
        specifier,
        "vue" | "@vue/runtime-core" | "@vue/runtime-dom" | "vue-router"
    )
}

#[cfg(test)]
mod tests;

#[cfg(test)]
mod augmentation_import_tests;

#[cfg(test)]
mod path_manifest_tests;

#[cfg(test)]
mod content_mapper_tests;
