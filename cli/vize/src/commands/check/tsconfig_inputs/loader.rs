//! Loading, parsing, and `extends`/`references` resolution for `tsconfig.json`.

use std::path::{Path, PathBuf};

use serde_json::Value;
use vize_shared_lib::{FxHashMap, profile, profiler::global_profiler};
use vize_typechecker::batch::{TsconfigOwnershipCache, TsconfigSourceKind};

use super::chain::ConfigChain;
use super::glob::{compiler_option_dir_exclude, normalize_input_path};
use super::jsonc::parse_jsonc_value;
use super::spec::{GlobSpec, RelativePathSpec, TsconfigDeclarationOptions, TsconfigInputSpec};

/// Run-scoped memo for merged tsconfig input specs, keyed by canonical
/// tsconfig path.
///
/// Resolving tsconfig ownership for an explicit file subset asks the same
/// tsconfig chain about every checked file; without a cache each question
/// re-reads and re-parses the chain and recompiles every include/exclude
/// `GlobSpec`. One cache per `vize check` run keeps that work at once per
/// tsconfig with no cross-run staleness.
#[derive(Default)]
pub(crate) struct TsconfigInputCache {
    specs: FxHashMap<PathBuf, Option<TsconfigInputSpec>>,
    ownership: TsconfigOwnershipCache,
    /// Canonical spellings of configs and checked files, resolved once a run.
    normalized: FxHashMap<PathBuf, PathBuf>,
}

impl TsconfigInputCache {
    /// Resolve a solution-style project's transitive reference graph once per
    /// check run. Callers receive an owned list so they can continue loading
    /// specs through this same mutable cache without overlapping borrows.
    pub(super) fn project_paths(&mut self, tsconfig_path: &Path) -> Vec<PathBuf> {
        self.ownership.project_paths(tsconfig_path)
    }

    /// The first entry of [`Self::project_paths`], without resolving the
    /// root's references: a root with inputs of its own never needs them.
    pub(super) fn project_root_path(&mut self, tsconfig_path: &Path) -> PathBuf {
        self.ownership.project_root_path(tsconfig_path)
    }

    /// `normalize_input_path`, memoized for this run.
    pub(super) fn normalize(&mut self, path: &Path) -> PathBuf {
        self.normalized
            .entry(path.to_path_buf())
            .or_insert_with_key(|path| normalize_input_path(path))
            .clone()
    }

    /// Preserve a discovered source's authored spelling when it is linked.
    pub(super) fn effective_config_for_source(
        &mut self,
        tsconfig_path: &Path,
        source_path: &Path,
        normalized: &Path,
        source_kind: TsconfigSourceKind,
    ) -> PathBuf {
        if source_path == normalized {
            return self.effective_config_for_normalized_source(
                tsconfig_path,
                normalized,
                source_kind,
            );
        }
        self.ownership
            .effective_config_for_source(tsconfig_path, source_path, source_kind)
    }

    /// Ownership of a source already spelled by [`Self::normalize`].
    pub(super) fn effective_config_for_normalized_source(
        &mut self,
        tsconfig_path: &Path,
        source_path: &Path,
        source_kind: TsconfigSourceKind,
    ) -> PathBuf {
        self.ownership.effective_config_for_normalized_source(
            tsconfig_path,
            source_path,
            source_kind,
        )
    }

    pub(super) fn project_allows_js(&mut self, tsconfig_path: &Path) -> bool {
        self.ownership.project_allows_js(tsconfig_path)
    }

    /// Load (or reuse) the merged input spec for `tsconfig_path`. Returns
    /// `None` when the tsconfig chain cannot be read, exactly like an uncached
    /// `load_tsconfig_inputs` call.
    pub(super) fn load(&mut self, tsconfig_path: &Path) -> Option<&TsconfigInputSpec> {
        let resolved = self.normalize(tsconfig_path);
        self.specs
            .entry(resolved)
            .or_insert_with_key(|resolved| load_tsconfig_inputs(resolved))
            .as_ref()
    }
}

fn load_tsconfig_inputs(tsconfig_path: &Path) -> Option<TsconfigInputSpec> {
    let mut chain = ConfigChain::default();
    load_tsconfig_inputs_inner(tsconfig_path, &mut chain).ok()
}

fn load_tsconfig_inputs_inner(
    tsconfig_path: &Path,
    chain: &mut ConfigChain<TsconfigInputSpec>,
) -> Result<TsconfigInputSpec, std::io::Error> {
    let resolved = normalize_input_path(tsconfig_path);
    chain.load(&resolved, |chain| {
        let content = tracked_read_to_string(&resolved)?;
        let value = parse_jsonc_value(&content).unwrap_or(Value::Null);
        let dir = resolved.parent().unwrap_or(Path::new("."));

        let mut merged = TsconfigInputSpec::default();
        for extends in read_extends_entries(&value) {
            let Some(extends_path) = resolve_extended_tsconfig(&resolved, &extends) else {
                continue;
            };
            let extended = load_tsconfig_inputs_inner(&extends_path, chain)?;
            merged.apply_extended(extended);
        }

        if let Some(files) = read_string_array(&value, "files") {
            merged.has_files = true;
            merged.files = files
                .into_iter()
                .map(|value| RelativePathSpec::new(dir, &value))
                .collect();
        }

        if let Some(includes) = read_string_array(&value, "include") {
            merged.has_includes = true;
            merged.includes = includes
                .into_iter()
                .filter_map(|value| GlobSpec::include(dir, &value))
                .collect();
        }

        if let Some(excludes) = read_string_array(&value, "exclude") {
            merged.has_excludes = true;
            merged.excludes = excludes
                .into_iter()
                .filter_map(|value| GlobSpec::exclude(dir, &value))
                .collect();
        }

        let compiler_options = value.get("compilerOptions").and_then(Value::as_object);
        let own_allow_js = compiler_options.and_then(|options| options.get("allowJs"));
        if resolved
            .file_name()
            .is_some_and(|name| name == "jsconfig.json")
        {
            merged.allow_js = match own_allow_js {
                None => Some(true),
                Some(value) => value.as_bool(),
            };
        } else if let Some(allow_js) = own_allow_js.and_then(Value::as_bool) {
            merged.allow_js = Some(allow_js);
        }
        if let Some(check_js) = compiler_options
            .and_then(|options| options.get("checkJs"))
            .and_then(Value::as_bool)
        {
            merged.check_js = Some(check_js);
        }

        merged.declares_references = value
            .get("references")
            .and_then(Value::as_array)
            .is_some_and(|references| !references.is_empty());
        if let Some(out_dir) = compiler_option_dir_exclude(&value, dir, "outDir") {
            merged.out_dir_exclude = Some(out_dir);
        }
        if let Some(declaration_dir) = compiler_option_dir_exclude(&value, dir, "declarationDir") {
            merged.declaration_dir_exclude = Some(declaration_dir);
        }
        Ok(merged)
    })
}

pub(crate) fn load_tsconfig_declaration_options(
    tsconfig_path: &Path,
) -> TsconfigDeclarationOptions {
    let mut chain = ConfigChain::default();
    load_tsconfig_declaration_options_inner(tsconfig_path, &mut chain).unwrap_or_default()
}

fn load_tsconfig_declaration_options_inner(
    tsconfig_path: &Path,
    chain: &mut ConfigChain<TsconfigDeclarationOptions>,
) -> Result<TsconfigDeclarationOptions, std::io::Error> {
    let resolved = normalize_input_path(tsconfig_path);
    chain.load(&resolved, |chain| {
        let content = tracked_read_to_string(&resolved)?;
        let value = parse_jsonc_value(&content).unwrap_or(Value::Null);
        let dir = resolved.parent().unwrap_or(Path::new("."));

        let mut merged = TsconfigDeclarationOptions::default();
        for extends in read_extends_entries(&value) {
            let Some(extends_path) = resolve_extended_tsconfig(&resolved, &extends) else {
                continue;
            };
            let extended = load_tsconfig_declaration_options_inner(&extends_path, chain)?;
            merged.apply_extended(extended);
        }

        let Some(compiler_options) = value.get("compilerOptions").and_then(Value::as_object) else {
            return Ok(merged);
        };

        if let Some(declaration_dir) = compiler_options
            .get("declarationDir")
            .and_then(Value::as_str)
        {
            merged.declaration_dir = Some(resolve_tsconfig_path_option(dir, declaration_dir));
        }
        if let Some(out_dir) = compiler_options.get("outDir").and_then(Value::as_str) {
            merged.out_dir = Some(resolve_tsconfig_path_option(dir, out_dir));
        }
        if let Some(declaration_map) = compiler_options
            .get("declarationMap")
            .and_then(Value::as_bool)
        {
            merged.declaration_map = Some(declaration_map);
        }

        Ok(merged)
    })
}

pub(crate) fn resolve_extended_tsconfig(tsconfig_path: &Path, extends: &str) -> Option<PathBuf> {
    let base_dir = tsconfig_path.parent().unwrap_or(Path::new("."));
    let mut candidates = Vec::new();

    if Path::new(extends).is_absolute() || extends.starts_with('.') {
        push_tsconfig_candidates(
            &mut candidates,
            if Path::new(extends).is_absolute() {
                PathBuf::from(extends)
            } else {
                base_dir.join(extends)
            },
        );
    } else {
        push_node_modules_tsconfig_candidates(&mut candidates, base_dir, extends);
    }

    candidates.into_iter().find(|candidate| candidate.is_file())
}

fn resolve_tsconfig_path_option(base_dir: &Path, value: &str) -> PathBuf {
    let path = Path::new(value);
    if path.is_absolute() {
        path.to_path_buf()
    } else {
        base_dir.join(path)
    }
}

fn push_node_modules_tsconfig_candidates(
    candidates: &mut Vec<PathBuf>,
    base_dir: &Path,
    extends: &str,
) {
    let mut current = Some(base_dir);
    while let Some(dir) = current {
        let node_modules = dir.join("node_modules");
        if let Some((package, subpath)) = split_package_specifier(extends) {
            let package_root = node_modules.join(package);
            if let Some(subpath) = subpath {
                push_tsconfig_candidates(candidates, package_root.join(subpath));
            } else {
                push_package_json_tsconfig_candidates(candidates, &package_root);
                candidates.push(package_root.join("tsconfig.json"));
            }
        } else {
            push_tsconfig_candidates(candidates, node_modules.join(extends));
        }
        current = dir.parent();
    }
}

fn split_package_specifier(extends: &str) -> Option<(&str, Option<&str>)> {
    let mut parts = extends.split('/');
    let first = parts.next()?;
    if first.is_empty() {
        return None;
    }

    if first.starts_with('@') {
        let name = parts.next()?;
        if name.is_empty() {
            return None;
        }
        let package_len = first.len() + 1 + name.len();
        let subpath = extends
            .get(package_len + 1..)
            .filter(|value| !value.is_empty());
        return Some((extends.get(..package_len)?, subpath));
    }

    let subpath = extends
        .get(first.len() + 1..)
        .filter(|value| !value.is_empty());
    Some((first, subpath))
}

fn push_package_json_tsconfig_candidates(candidates: &mut Vec<PathBuf>, package_root: &Path) {
    let package_json_path = package_root.join("package.json");
    let Some(tsconfig) = tracked_read_to_string(&package_json_path)
        .ok()
        .and_then(|content| parse_jsonc_value(&content).ok())
        .and_then(|value| {
            value
                .get("tsconfig")
                .and_then(Value::as_str)
                .map(str::to_owned)
        })
    else {
        return;
    };

    push_tsconfig_candidates(candidates, package_root.join(tsconfig));
}

pub(super) fn tracked_read_to_string(path: &Path) -> Result<std::string::String, std::io::Error> {
    match profile!(
        "cli.check.tsconfig.read",
        crate::commands::read_scope::read_to_string(path)
    ) {
        Ok(content) => {
            global_profiler().record_fs_read_to_string(content.len());
            Ok(content)
        }
        Err(error) => {
            global_profiler().record_fs_read_to_string_failure();
            Err(error)
        }
    }
}

fn push_tsconfig_candidates(candidates: &mut Vec<PathBuf>, base: PathBuf) {
    candidates.push(base.clone());
    if base.extension().is_none() {
        candidates.push(base.with_extension("json"));
        candidates.push(base.join("tsconfig.json"));
    }
}

fn read_string_array(value: &Value, key: &str) -> Option<Vec<std::string::String>> {
    value.get(key).and_then(Value::as_array).map(|items| {
        items
            .iter()
            .filter_map(|item| item.as_str().map(std::string::String::from))
            .collect()
    })
}

pub(crate) fn read_extends_entries(value: &Value) -> Vec<std::string::String> {
    match value.get("extends") {
        Some(Value::String(extends)) => vec![extends.clone()],
        Some(Value::Array(extends)) => extends
            .iter()
            .filter_map(|item| item.as_str().map(std::string::String::from))
            .collect(),
        _ => Vec::new(),
    }
}
