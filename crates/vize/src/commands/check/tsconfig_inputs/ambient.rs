//! Ambient declaration collection for partial `vize check` runs.

use std::{
    fs,
    path::{Path, PathBuf},
};

use oxc_allocator::Allocator;
use oxc_ast::ast::{Statement, TSModuleDeclarationName};
use oxc_parser::Parser;
use oxc_span::SourceType;

use crate::commands::check::imports::extract_module_specifier_occurrences;
use vize_l0::FxHashSet;

use super::NODE_MODULES_DIR;
use super::collect_default_check_files_inner;
use super::glob::normalize_input_path;
use super::loader::TsconfigInputCache;
use super::matching::{is_nuxt_import_manifest_path, path_has_component};
use super::type_references::{
    DeclarationContents, collect_tsconfig_type_packages, reference_directive_lines,
    reference_type_packages, resolve_type_package_declaration_files,
    resolve_type_reference_declaration_files_reading,
};

mod augmentation_imports;
mod content_mapper;
mod installed_references;
mod nuxt_reference_overrides;
mod realpaths;
mod relative_type_directives;
mod top_level;

pub(crate) use augmentation_imports::AugmentationImports;
pub(crate) use installed_references::installed_reference_declarations;
pub(crate) use nuxt_reference_overrides::nuxt_reference_overrides;
pub(crate) use relative_type_directives::collect_installed_type_references;

pub(crate) use content_mapper::{
    collect_content_mapper_ambient_declarations, collect_selected_nuxt_import_manifests,
};
use realpaths::ReferenceRealpaths;
use top_level::{contains_declare_scope, has_top_level_import_or_export};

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
/// Keep project shims and Nuxt reference roots in scope. A bare Vue package
/// shim is excluded because it would replace the package types.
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
        None,
        relative_type_directives::Resolution::new(tsconfig_path, cache),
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
        Some(&visible),
        relative_type_directives::Resolution::new(tsconfig_path, cache),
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
    visible_files: Option<&FxHashSet<PathBuf>>,
    mut relative_types: relative_type_directives::Resolution<'_>,
) -> Vec<PathBuf> {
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
    let mut preserve_reference_roots = visible_files.is_some();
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
        let path_references =
            reference_path_declaration_files(&path, &content, Some(&project_root), &mut realpaths);
        // Keep hidden path-reference roots for TS6053. Scoped Nuxt checks also
        // need the configured root to preserve auto-import precedence.
        if is_configured_file
            && is_reference_manifest
            && match visible_files {
                Some(visible) => {
                    !visible.contains(&path)
                        && reference_directive_lines(&content)
                            .any(|line| reference_path_attribute(line).is_some())
                }
                None => {
                    path.ends_with(".nuxt/nuxt.d.ts")
                        && path_references
                            .iter()
                            .any(|reference| is_nuxt_import_manifest_path(reference))
                }
            }
        {
            hidden_reference_roots.push(path.clone());
        }

        for referenced in path_references {
            if seen.insert(referenced.clone()) {
                files.push(referenced);
            }
        }
        let mut imports_original_declaration = false;
        for referenced in relative_types.resolve(&path, &content, Some(&project_root)) {
            if relative_type_directives::import_specifier(&referenced).is_some() {
                // Keep the owner so its mirror can import the declaration at
                // the installed origin, not from an isolated declaration copy.
                imports_original_declaration = true;
            } else if seen.insert(referenced.clone()) {
                files.push(referenced);
            }
        }
        for referenced in reference_type_declaration_files(&path, &content, &mut contents) {
            if seen.insert(referenced.clone()) {
                files.push(referenced);
            }
        }

        if !is_nuxt_import_manifest_path(&path)
            && !declares_shadowing_ambient_module(&content)
            && (imports_original_declaration
                || explicit_type_declarations.contains(&path)
                || (!is_reference_manifest && contributes_ambient_declarations(&content)))
        {
            // Another generated global augmentation can compete with the
            // auto-imports supplied by a referenced Nuxt manifest.
            preserve_reference_roots = preserve_reference_roots
                || (path_has_component(&path, ".nuxt")
                    && contains_declare_scope(&content, "declare global"));
            declarations.push(path);
        }
    }

    if preserve_reference_roots {
        for path in hidden_reference_roots {
            if !declarations.contains(&path) {
                declarations.push(path);
            }
        }
    }
    declarations
}

/// Configured declaration membership before ambient-only filtering. Nuxt's
/// generated stubs must not invent globals from unrelated hidden siblings.
pub(crate) fn collect_declaration_reference_graph(
    configured_files: &[PathBuf],
) -> FxHashSet<PathBuf> {
    collect_declaration_reference_graph_reading(
        configured_files,
        DeclarationContents::default(),
        |_, _| {},
    )
}

/// [`collect_declaration_reference_graph`], handing `read` the path and content
/// of every declaration in the graph as it is read, so a caller that inspects
/// them reads each file once. A declaration whose text is in `contents`
/// (a package graph walk already read it) is taken from there, not read again.
pub(crate) fn collect_declaration_reference_graph_reading(
    configured_files: &[PathBuf],
    mut contents: DeclarationContents,
    mut read: impl FnMut(&Path, &str),
) -> FxHashSet<PathBuf> {
    // Reuse the program's already collected roots. Do not walk the workspace
    // or parse its configuration again for generated-stub discovery.
    let mut files = configured_files.to_vec();
    // Configured roots may live outside the app (Nuxt's custom buildDir).
    // Their explicit references retain membership across that boundary.
    follow_declaration_references(None, &mut files, &mut contents, &mut read);
    files
        .into_iter()
        .filter(|path| is_declaration_file(path))
        .collect()
}

fn follow_declaration_references(
    project_root: Option<&Path>,
    files: &mut Vec<PathBuf>,
    contents: &mut DeclarationContents,
    read: &mut dyn FnMut(&Path, &str),
) {
    let mut seen = files.iter().cloned().collect::<FxHashSet<_>>();
    let mut realpaths = ReferenceRealpaths::default();
    let mut index = 0;
    while let Some(path) = files.get(index).cloned() {
        index += 1;
        if !is_declaration_file(&path) {
            continue;
        }
        let Some(content) = contents
            .remove(&path)
            .or_else(|| fs::read_to_string(&path).ok())
        else {
            continue;
        };
        read(&path, &content);
        for referenced in
            reference_path_declaration_files(&path, &content, project_root, &mut realpaths)
        {
            if seen.insert(referenced.clone()) {
                files.push(referenced);
            }
        }
        for referenced in reference_type_declaration_files(&path, &content, contents) {
            if seen.insert(referenced.clone()) {
                files.push(referenced);
            }
        }
    }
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
fn declares_shadowing_ambient_module(content: &str) -> bool {
    if !content.contains("module")
        || (!content.contains("vue") && !content.contains('\\'))
        || has_top_level_import_or_export(content)
    {
        return false;
    }
    let allocator = Allocator::default();
    let parsed = Parser::new(&allocator, content, SourceType::d_ts()).parse();
    !parsed.panicked
        && !parsed.module_record.has_module_syntax
        && parsed.program.body.iter().any(|statement| {
            matches!(statement, Statement::TSModuleDeclaration(declaration)
                if matches!(&declaration.id, TSModuleDeclarationName::StringLiteral(name)
                    if is_shadowed_vue_package_specifier(name.value.as_str())))
        })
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
        // An owned declaration can register globals through its imports or
        // re-exports without declaring those globals in its own text.
        || !extract_module_specifier_occurrences(content).is_empty()
}

fn reference_path_declaration_files(
    path: &Path,
    content: &str,
    project_root: Option<&Path>,
    realpaths: &mut ReferenceRealpaths,
) -> Vec<PathBuf> {
    let Some(base_dir) = path.parent() else {
        return Vec::new();
    };
    reference_directive_lines(content)
        .filter_map(reference_path_attribute)
        .filter_map(|reference| {
            let resolved = realpaths.resolve(&base_dir.join(reference));
            (project_root.is_none_or(|root| resolved.starts_with(root))
                && !path_has_component(&resolved, NODE_MODULES_DIR)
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
) -> Vec<PathBuf> {
    let Some(base_dir) = path.parent() else {
        return Vec::new();
    };
    reference_type_packages(content)
        .iter()
        .flat_map(|reference| {
            resolve_type_reference_declaration_files_reading(base_dir, reference, contents)
        })
        .collect()
}

fn reference_path_attribute(line: &str) -> Option<&str> {
    let line = line.trim_start();
    if !line.starts_with("///") || !line.contains("<reference") {
        return None;
    }
    attribute_value(line, "path")
}

fn attribute_value<'a>(line: &'a str, name: &str) -> Option<&'a str> {
    let needle = vize_l0::cstr!("{name}=");
    let start = line.find(needle.as_str())? + needle.len();
    let quote = line.get(start..).unwrap_or_default().chars().next()?;
    if quote != '"' && quote != '\'' {
        return None;
    }
    let value_start = start + quote.len_utf8();
    let value_end = line.get(value_start..).unwrap_or_default().find(quote)? + value_start;
    line.get(value_start..value_end)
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
mod import_reference_tests;

#[cfg(test)]
mod content_mapper_tests;
