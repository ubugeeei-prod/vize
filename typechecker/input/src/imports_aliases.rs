use std::hash::{Hash, Hasher};
use std::path::{Path, PathBuf};

use serde_json::Value;
use vize_shared_lib::{FxHashSet, String};

use super::imports::ImportFileOptions;
use super::path_cache::CanonicalPathCache;
use super::tsconfig_inputs::{parse_jsonc_value, read_extends_entries, resolve_extended_tsconfig};

#[derive(Default, Hash)]
pub struct PathAliasResolver {
    aliases: Vec<PathAlias>,
    base_url: Option<PathBuf>,
    module_resolution: Option<String>,
    module: Option<String>,
    custom_conditions: Vec<String>,
    custom_conditions_set: bool,
    paths_set: bool,
}

#[derive(Hash)]
struct PathAlias {
    prefix: String,
    suffix: String,
    has_wildcard: bool,
    targets: Vec<String>,
    base_dir: PathBuf,
}

impl PathAliasResolver {
    pub fn from_tsconfig(tsconfig_path: Option<&Path>) -> Self {
        let Some(tsconfig_path) = tsconfig_path else {
            return Self::default();
        };
        let mut seen = FxHashSet::default();
        load_aliases(tsconfig_path, &mut seen).unwrap_or_default()
    }

    /// Identifies this configuration, so a cache keyed by it never answers a
    /// walk configured differently. Equal configurations share one value.
    pub(super) fn fingerprint(&self) -> u64 {
        let mut hasher = std::hash::DefaultHasher::new();
        self.hash(&mut hasher);
        hasher.finish()
    }

    /// Identifies the package resolution contexts these options derive.
    /// Unlike [`Self::fingerprint`], `paths` and `baseUrl` stay out, and
    /// equivalent `module` spellings agree.
    pub(super) fn resolution_fingerprint(aliases: Option<&Self>) -> u64 {
        let unset = Self::default();
        let aliases = aliases.unwrap_or(&unset);
        let mut hasher = std::hash::DefaultHasher::new();
        vize_typechecker_config::PackageResolutionContext::settings_identity(
            aliases.module_resolution.as_deref(),
            aliases.module.as_deref(),
            aliases.custom_conditions.iter().cloned(),
        )
        .hash(&mut hasher);
        hasher.finish()
    }

    pub(super) fn resolve(
        &self,
        specifier: &str,
        canonical_paths: &mut CanonicalPathCache,
        options: impl Into<ImportFileOptions>,
        resolve_base: impl Fn(&Path, &mut CanonicalPathCache, ImportFileOptions) -> Option<PathBuf>,
    ) -> Option<PathBuf> {
        let options = options.into();
        if let Some((alias, matched)) = self.selected_alias(specifier) {
            for target in &alias.targets {
                let target = if target.contains('*') {
                    alias.base_dir.join(target.replace('*', matched))
                } else {
                    alias.base_dir.join(target.as_str())
                };
                if let Some(resolved) = resolve_base(&target, canonical_paths, options) {
                    return Some(resolved);
                }
            }
        }
        self.base_url
            .as_ref()
            .and_then(|base_url| resolve_base(&base_url.join(specifier), canonical_paths, options))
    }

    pub(super) fn resolve_with_inputs(
        &self,
        specifier: &str,
        canonical_paths: &mut CanonicalPathCache,
        options: impl Into<ImportFileOptions>,
        mut resolve_base: impl FnMut(
            &Path,
            &mut CanonicalPathCache,
            ImportFileOptions,
        ) -> (Option<PathBuf>, Vec<PathBuf>),
    ) -> (Option<PathBuf>, Vec<PathBuf>) {
        let options = options.into();
        let mut inputs = Vec::new();
        if let Some((alias, matched)) = self.selected_alias(specifier) {
            for target in &alias.targets {
                let target = if target.contains('*') {
                    alias.base_dir.join(target.replace('*', matched))
                } else {
                    alias.base_dir.join(target.as_str())
                };
                let (resolved, consulted) = resolve_base(&target, canonical_paths, options);
                inputs.extend(consulted);
                if resolved.is_some() {
                    return (resolved, inputs);
                }
            }
        }
        if let Some(base_url) = &self.base_url {
            let (resolved, consulted) =
                resolve_base(&base_url.join(specifier), canonical_paths, options);
            inputs.extend(consulted);
            return (resolved, inputs);
        }
        (None, inputs)
    }

    fn selected_alias<'a>(&'a self, specifier: &'a str) -> Option<(&'a PathAlias, &'a str)> {
        let mut selected: Option<(&PathAlias, &str)> = None;
        for alias in &self.aliases {
            let Some(matched) = alias.match_specifier(specifier) else {
                continue;
            };
            if !alias.has_wildcard {
                return Some((alias, matched));
            }
            if selected.is_none_or(|(current, _)| alias.prefix.len() > current.prefix.len()) {
                selected = Some((alias, matched));
            }
        }
        selected
    }

    pub(super) fn package_resolution_context(
        &self,
        resolver: &mut vize_typechecker_config::PackageRouteResolver,
        importer: &Path,
        occurrence_mode: vize_typechecker_config::PackageResolutionMode,
    ) -> (
        vize_typechecker_config::PackageResolutionContext,
        Vec<PathBuf>,
    ) {
        resolver.resolution_context(
            importer,
            occurrence_mode,
            self.module_resolution.as_deref(),
            self.module.as_deref(),
            self.custom_conditions.iter().cloned(),
        )
    }

    pub(super) fn package_resolution_context_concurrent(
        &self,
        resolver: &vize_typechecker_config::PackageRouteResolver,
        importer: &Path,
        occurrence_mode: vize_typechecker_config::PackageResolutionMode,
    ) -> (
        vize_typechecker_config::PackageResolutionContext,
        Vec<PathBuf>,
    ) {
        resolver.resolution_context_concurrent(
            importer,
            occurrence_mode,
            self.module_resolution.as_deref(),
            self.module.as_deref(),
            self.custom_conditions.iter().cloned(),
        )
    }

    fn merge_from(&mut self, parent: Self) {
        if parent.module_resolution.is_some() {
            self.module_resolution = parent.module_resolution;
        }
        if parent.module.is_some() {
            self.module = parent.module;
        }
        if parent.custom_conditions_set {
            self.custom_conditions = parent.custom_conditions;
            self.custom_conditions_set = true;
        }
        if parent.base_url.is_some() {
            self.base_url = parent.base_url;
        }
        if parent.paths_set {
            self.aliases = parent.aliases;
            self.paths_set = true;
        }
    }
}

impl PathAlias {
    fn match_specifier<'a>(&self, specifier: &'a str) -> Option<&'a str> {
        if !self.has_wildcard {
            return (self.prefix == specifier).then_some("");
        }
        specifier
            .strip_prefix(self.prefix.as_str())?
            .strip_suffix(self.suffix.as_str())
    }
}

fn load_aliases(
    tsconfig_path: &Path,
    seen: &mut FxHashSet<PathBuf>,
) -> std::io::Result<PathAliasResolver> {
    let tsconfig_path = crate::read_scope::canonicalize(tsconfig_path)
        .unwrap_or_else(|_| tsconfig_path.to_path_buf());
    if !seen.insert(tsconfig_path.clone()) {
        return Ok(PathAliasResolver::default());
    }

    let content = crate::read_scope::read_to_string(&tsconfig_path)?;
    let value = parse_jsonc_value(&content).unwrap_or(Value::Null);
    let dir = tsconfig_path.parent().unwrap_or(Path::new("."));

    let mut resolver = PathAliasResolver::default();
    for extends in read_extends_entries(&value) {
        if let Some(extended) = resolve_extended_tsconfig(&tsconfig_path, &extends) {
            resolver.merge_from(load_aliases(&extended, seen)?);
        }
    }

    let Some(options) = value.get("compilerOptions").and_then(Value::as_object) else {
        return Ok(resolver);
    };
    if let Some(module_resolution) = options.get("moduleResolution").and_then(Value::as_str) {
        resolver.module_resolution = Some(module_resolution.into());
    }
    if let Some(module) = options.get("module").and_then(Value::as_str) {
        resolver.module = Some(module.into());
    }
    if let Some(custom_conditions) = options.get("customConditions") {
        resolver.custom_conditions_set = true;
        resolver.custom_conditions = custom_conditions
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .map(String::from)
            .collect();
    }
    if let Some(base_url) = options
        .get("baseUrl")
        .and_then(Value::as_str)
        .map(|base| dir.join(base))
    {
        resolver.base_url = Some(base_url);
    }
    let Some(paths) = options.get("paths").and_then(Value::as_object) else {
        return Ok(resolver);
    };
    resolver.paths_set = true;
    let base_dir = resolver
        .base_url
        .clone()
        .unwrap_or_else(|| dir.to_path_buf());

    resolver.aliases.clear();
    for (pattern, targets) in paths {
        let Some(targets) = targets.as_array() else {
            continue;
        };
        let (prefix, suffix, has_wildcard) = split_pattern(pattern);
        let targets = targets
            .iter()
            .filter_map(Value::as_str)
            .map(String::from)
            .collect::<Vec<_>>();
        if !targets.is_empty() {
            resolver.aliases.push(PathAlias {
                prefix,
                suffix,
                has_wildcard,
                targets,
                base_dir: base_dir.clone(),
            });
        }
    }
    resolver
        .aliases
        .sort_by_key(|alias| std::cmp::Reverse(alias.prefix.len()));
    Ok(resolver)
}

fn split_pattern(pattern: &str) -> (String, String, bool) {
    match pattern.split_once('*') {
        Some((prefix, suffix)) => (prefix.into(), suffix.into(), true),
        None => (pattern.into(), String::default(), false),
    }
}

/// Selected override bases of each specifier, using the existing tsconfig
/// origin and alias policy. An effective configuration that cannot be
/// reconciled is deliberately unknown. The configuration is loaded and
/// reconciled once for all specifiers: none of that depends on the specifier.
pub fn mapper_override_candidates(
    config_file_name: &Path,
    effective_options: &Value,
    specifiers: &[&str],
) -> Option<Vec<Vec<PathBuf>>> {
    let resolver = PathAliasResolver::from_tsconfig(Some(config_file_name));
    let options = effective_options.as_object()?;
    let directory = config_file_name.parent()?;
    match (&resolver.base_url, options.get("baseUrl")) {
        (None, None) => {}
        (Some(configured), Some(Value::String(effective))) => {
            let mut paths = CanonicalPathCache::default();
            if paths.canonicalize(configured) != paths.canonicalize(&directory.join(effective)) {
                return None;
            }
        }
        _ => return None,
    }
    match (resolver.paths_set, options.get("paths")) {
        (false, None) => {}
        (true, Some(Value::Object(effective))) => {
            if effective.len() != resolver.aliases.len() {
                return None;
            }
            for alias in &resolver.aliases {
                let pattern = if alias.has_wildcard {
                    vize_shared_lib::cstr!("{}*{}", alias.prefix, alias.suffix)
                } else {
                    alias.prefix.clone()
                };
                let targets = effective.get(pattern.as_str())?.as_array()?;
                if targets.len() != alias.targets.len()
                    || targets
                        .iter()
                        .zip(&alias.targets)
                        .any(|(actual, expected)| actual.as_str() != Some(expected.as_str()))
                {
                    return None;
                }
            }
        }
        _ => return None,
    }
    if resolver.base_url.is_none()
        && let Some(origin) = options.get("pathsBasePath")
    {
        let origin = directory.join(origin.as_str()?);
        let mut paths = CanonicalPathCache::default();
        if resolver
            .aliases
            .iter()
            .any(|alias| paths.canonicalize(&alias.base_dir) != paths.canonicalize(&origin))
        {
            return None;
        }
    }
    let mut paths = CanonicalPathCache::default();
    Some(
        specifiers
            .iter()
            .map(|specifier| {
                resolver
                    .resolve_with_inputs(specifier, &mut paths, false, |base, _, _| {
                        (None, vec![base.to_path_buf()])
                    })
                    .1
            })
            .collect(),
    )
}

mod vue_template_ref;
pub(super) use vue_template_ref::{
    imports_alias_reexports_vue_template_ref, imports_alias_vue_template_ref,
};

#[cfg(test)]
mod tests;
