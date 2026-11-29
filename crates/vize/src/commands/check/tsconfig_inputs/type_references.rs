//! `/// <reference types="..." />` package declaration resolution.

use std::{
    fs,
    path::{Path, PathBuf},
};

use serde_json::Value;
use vize_l0::{FxHashMap, FxHashSet};

use super::jsonc::parse_jsonc_value;

mod resolution_mode;
pub(crate) use resolution_mode::TypeReferenceContext;
mod tsconfig_types;

pub(crate) use tsconfig_types::collect_tsconfig_type_packages;

pub(crate) fn reference_type_packages(content: &str) -> Vec<std::string::String> {
    reference_directive_lines(content)
        .filter_map(reference_types_attribute)
        .map(std::string::String::from)
        .collect()
}

/// The lines of `content`, as [`str::lines`] splits them, that contain
/// `<reference`. Only those can hold a triple-slash reference directive, and
/// a declaration's other lines are skipped without being split.
pub(crate) fn reference_directive_lines(content: &str) -> impl Iterator<Item = &str> {
    let bytes = content.as_bytes();
    let mut next_line = 0;
    memchr::memmem::find_iter(bytes, b"<reference").filter_map(move |hit| {
        if hit < next_line {
            return None;
        }
        let before = bytes.get(..hit).unwrap_or_default();
        let start = memchr::memrchr(b'\n', before).map_or(0, |newline| newline + 1);
        let after = bytes.get(hit..).unwrap_or_default();
        next_line = memchr::memchr(b'\n', after).map_or(bytes.len(), |newline| hit + newline + 1);
        content.get(start..)?.lines().next()
    })
}

/// The text of each declaration a package graph walk read, by the path it
/// returned, so a caller that reads the returned files reads each once.
pub(crate) type DeclarationContents = FxHashMap<PathBuf, String>;

pub(crate) fn resolve_type_package_declaration_files(
    project_root: &Path,
    reference: &str,
) -> Vec<PathBuf> {
    resolve_type_reference_declaration_files(project_root, reference)
}

pub(crate) fn resolve_type_reference_declaration_files(
    search_start: &Path,
    reference: &str,
) -> Vec<PathBuf> {
    resolve_type_reference_declaration_files_reading(
        search_start,
        reference,
        &mut DeclarationContents::default(),
    )
}

/// [`resolve_type_reference_declaration_files`], keeping in `contents` the
/// text of every declaration the package graph walk read.
pub(crate) fn resolve_type_reference_declaration_files_reading(
    search_start: &Path,
    reference: &str,
    contents: &mut DeclarationContents,
) -> Vec<PathBuf> {
    resolve_type_reference_declaration_files_with_mode_reading(
        search_start,
        reference,
        None,
        &TypeReferenceContext::default(),
        contents,
    )
}

/// Resolve an explicit directive mode before recording its declaration graph.
/// Unknown modes remain unresolved so the original directive still reaches TS.
pub(crate) fn resolve_type_reference_declaration_files_with_mode_reading(
    search_start: &Path,
    reference: &str,
    mode: Option<&str>,
    context: &TypeReferenceContext,
    contents: &mut DeclarationContents,
) -> Vec<PathBuf> {
    if mode.is_some_and(|mode| !matches!(mode, "import" | "require")) {
        return Vec::new();
    }
    let Some(reference) = TypeReference::parse(reference) else {
        return Vec::new();
    };

    let conditions = if mode.is_some() {
        let Some(conditions) = context.conditions() else {
            return Vec::new();
        };
        Some(conditions)
    } else {
        None
    };
    for package_root in type_package_roots(search_start, reference.package.as_str()) {
        if let Some(files) =
            package_declaration_files(&package_root, reference.subpath, mode, conditions, contents)
        {
            return files;
        }
    }

    Vec::new()
}

fn reference_types_attribute(line: &str) -> Option<&str> {
    reference_attribute(line, "types")
}

pub(crate) fn reference_attribute<'a>(line: &'a str, name: &str) -> Option<&'a str> {
    let line = line.trim_start();
    if !line.starts_with("///") || !line.contains("<reference") {
        return None;
    }
    attribute_value(line, name)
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

struct TypeReference<'a> {
    package: std::string::String,
    subpath: Option<&'a str>,
}

impl<'a> TypeReference<'a> {
    fn parse(reference: &'a str) -> Option<Self> {
        let reference = reference.trim();
        if reference.is_empty() || reference.starts_with('.') || reference.starts_with('/') {
            return None;
        }

        let package_end = if let Some(scoped) = reference.strip_prefix('@') {
            let scope_end = scoped.find('/')?;
            let name_start = scope_end + 2;
            let name = reference.get(name_start..)?;
            name.find('/')
                .map_or(reference.len(), |name_end| name_start + name_end)
        } else {
            reference.find('/').unwrap_or(reference.len())
        };

        let package = reference.get(..package_end)?;
        if package.ends_with('/') || package.is_empty() {
            return None;
        }
        let subpath = reference
            .get(package_end + 1..)
            .filter(|subpath| !subpath.is_empty());

        Some(Self {
            package: std::string::String::from(package),
            subpath,
        })
    }
}

fn type_package_roots(search_start: &Path, package: &str) -> Vec<PathBuf> {
    let mut roots = Vec::new();
    let mut seen = FxHashSet::default();
    let mut current = if search_start.is_file() {
        search_start.parent()
    } else {
        Some(search_start)
    };

    while let Some(dir) = current {
        let node_modules = dir.join("node_modules");
        push_existing_package_root(&mut roots, &mut seen, node_modules.join(package));
        if let Some(types_package) = fallback_types_package_name(package) {
            push_existing_package_root(&mut roots, &mut seen, node_modules.join(types_package));
        }
        current = dir.parent();
    }

    roots
}

fn push_existing_package_root(
    roots: &mut Vec<PathBuf>,
    seen: &mut FxHashSet<PathBuf>,
    package_root: PathBuf,
) {
    if package_root.is_dir() {
        let package_root = normalize_path_lexically(&package_root);
        if seen.insert(package_root.clone()) {
            roots.push(package_root);
        }
    }
}

fn fallback_types_package_name(package: &str) -> Option<std::string::String> {
    if package.starts_with("@types/") {
        return None;
    }
    if let Some(scoped) = package.strip_prefix('@') {
        let mut parts = scoped.split('/');
        let scope = parts.next()?;
        let name = parts.next()?;
        return Some(vize_l0::cstr!("@types/{scope}__{name}").into());
    }
    Some(vize_l0::cstr!("@types/{package}").into())
}

fn package_declaration_files(
    package_root: &Path,
    subpath: Option<&str>,
    mode: Option<&str>,
    conditions: Option<&resolution_mode::ReferenceConditions>,
    contents: &mut DeclarationContents,
) -> Option<Vec<PathBuf>> {
    for entry in package_declaration_entry_candidates(package_root, subpath, mode, conditions) {
        if is_declaration_path(&entry) && entry.is_file() {
            return Some(collect_package_declaration_graph(
                &entry,
                package_root,
                contents,
            ));
        }
    }

    None
}

fn package_declaration_entry_candidates(
    package_root: &Path,
    subpath: Option<&str>,
    mode: Option<&str>,
    conditions: Option<&resolution_mode::ReferenceConditions>,
) -> Vec<PathBuf> {
    let mut candidates = Vec::new();
    let package_json_path = package_root.join("package.json");
    if let Ok(content) = fs::read_to_string(&package_json_path)
        && let Ok(package_json) = parse_jsonc_value(&content)
    {
        if let Some(mode) = mode
            && let Some(conditions) = conditions
            && let Some(entries) =
                resolution_mode::export_entries(&content, package_root, subpath, mode, conditions)
        {
            return entries;
        }
        if let Some(subpath) = subpath {
            collect_subpath_export_type_entries(
                &package_json,
                package_root,
                subpath,
                &mut candidates,
            );
        } else {
            collect_root_package_type_entries(&package_json, package_root, &mut candidates);
        }
    }

    match subpath {
        Some(subpath) => {
            push_declaration_entry_candidate(&mut candidates, package_root.join(subpath))
        }
        None => push_declaration_entry_candidate(&mut candidates, package_root.join("index.d.ts")),
    }
    candidates
}

fn collect_root_package_type_entries(
    package_json: &Value,
    package_root: &Path,
    candidates: &mut Vec<PathBuf>,
) {
    for field in ["types", "typings"] {
        if let Some(types) = package_json.get(field).and_then(Value::as_str) {
            push_declaration_entry_candidate(candidates, package_root.join(types));
        }
    }

    if let Some(exports) = package_json.get("exports") {
        let root_export = exports.get(".").unwrap_or(exports);
        collect_export_type_entries(root_export, package_root, candidates);
    }
}

fn collect_subpath_export_type_entries(
    package_json: &Value,
    package_root: &Path,
    subpath: &str,
    candidates: &mut Vec<PathBuf>,
) {
    let Some(exports) = package_json.get("exports") else {
        return;
    };
    let key = vize_l0::cstr!("./{subpath}");
    if let Some(export) = exports.get(key.as_str()) {
        collect_export_type_entries(export, package_root, candidates);
    }
}

fn collect_export_type_entries(value: &Value, package_root: &Path, candidates: &mut Vec<PathBuf>) {
    match value {
        Value::String(path) => {
            push_declaration_entry_candidate(candidates, package_root.join(path))
        }
        Value::Array(values) => {
            for value in values {
                collect_export_type_entries(value, package_root, candidates);
            }
        }
        Value::Object(map) => {
            if let Some(types) = map.get("types").and_then(Value::as_str) {
                push_declaration_entry_candidate(candidates, package_root.join(types));
            }
            for value in map.values() {
                collect_export_type_entries(value, package_root, candidates);
            }
        }
        _ => {}
    }
}

fn push_declaration_entry_candidate(candidates: &mut Vec<PathBuf>, path: PathBuf) {
    push_unique_candidate(candidates, path.clone());
    if path.extension().is_none() {
        push_unique_candidate(candidates, path.with_extension("d.ts"));
        push_unique_candidate(candidates, path.with_extension("d.mts"));
        push_unique_candidate(candidates, path.with_extension("d.cts"));
        push_unique_candidate(candidates, path.join("index.d.ts"));
        push_unique_candidate(candidates, path.join("index.d.mts"));
        push_unique_candidate(candidates, path.join("index.d.cts"));
    }
}

fn push_unique_candidate(candidates: &mut Vec<PathBuf>, path: PathBuf) {
    if !candidates.contains(&path) {
        candidates.push(path);
    }
}

fn collect_package_declaration_graph(
    entry: &Path,
    package_root: &Path,
    contents: &mut DeclarationContents,
) -> Vec<PathBuf> {
    let package_root = normalize_path_lexically(package_root);
    let mut files = Vec::new();
    let mut seen = FxHashSet::default();
    let mut queue = vec![entry.to_path_buf()];

    while let Some(path) = queue.pop() {
        let path = normalize_path_lexically(&path);
        if !seen.insert(path.clone()) {
            continue;
        }
        files.push(path.clone());

        let Ok(content) = fs::read_to_string(&path) else {
            continue;
        };
        let Some(base_dir) = path.parent() else {
            continue;
        };
        for reference in reference_directive_lines(&content).filter_map(reference_path_attribute) {
            let referenced = normalize_path_lexically(&base_dir.join(reference));
            if referenced.starts_with(&package_root)
                && is_declaration_path(&referenced)
                && referenced.is_file()
            {
                queue.push(referenced);
            }
        }
        contents.insert(path, content);
    }

    files
}

fn normalize_path_lexically(path: &Path) -> PathBuf {
    let mut normalized = PathBuf::new();
    for component in path.components() {
        match component {
            std::path::Component::CurDir => {}
            std::path::Component::ParentDir => {
                if !normalized.pop() {
                    normalized.push(component.as_os_str());
                }
            }
            _ => normalized.push(component.as_os_str()),
        }
    }
    normalized
}

fn reference_path_attribute(line: &str) -> Option<&str> {
    let line = line.trim_start();
    if !line.starts_with("///") || !line.contains("<reference") {
        return None;
    }
    attribute_value(line, "path")
}

fn is_declaration_path(path: &Path) -> bool {
    path.file_name()
        .and_then(|name| name.to_str())
        .is_some_and(|name| {
            name.ends_with(".d.ts") || name.ends_with(".d.mts") || name.ends_with(".d.cts")
        })
}

#[cfg(test)]
mod tests;
