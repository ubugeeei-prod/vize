use super::{InheritedPaths, Path, PathBuf};
use vize_shared_lib::typescript_project::{
    CompilerConfigHost, normalize_path_lexically, parse_jsonc_value,
};

/// Configs one `extends` resolution may read. Real chains are a few files
/// long; a config can name the same parent many times at every level, and
/// without a bound each level would multiply the reads of the one below.
const MAX_CONFIG_LOADS: usize = 256;

pub(super) fn inherited_paths(
    config_path: &Path,
    stack: &mut Vec<PathBuf>,
) -> Option<InheritedPaths> {
    inherited_paths_within(config_path, stack, &mut 0)
}

fn inherited_paths_within(
    config_path: &Path,
    stack: &mut Vec<PathBuf>,
    loads: &mut usize,
) -> Option<InheritedPaths> {
    let normalized = normalize_path_lexically(config_path);
    if stack.iter().any(|seen| seen == &normalized) {
        return None;
    }
    if *loads >= MAX_CONFIG_LOADS {
        return None;
    }
    *loads += 1;
    let value = EditorConfigHost.read_jsonc(config_path).ok()?;
    stack.push(normalized);
    let mut inherited = InheritedPaths {
        paths_dir: None,
        entries: Vec::new(),
        base_url_dir: None,
        base_url: None,
    };
    if let Some(extends) = value.get("extends") {
        for spec in extend_specs(extends) {
            let Some(resolved) = EditorConfigHost.resolve_extends(config_path, spec) else {
                continue;
            };
            let Some(parent) = inherited_paths_within(&resolved, stack, loads) else {
                continue;
            };
            if parent.paths_dir.is_some() {
                inherited.paths_dir = parent.paths_dir;
                inherited.entries = parent.entries;
            }
            if parent.base_url.is_some() {
                inherited.base_url_dir = parent.base_url_dir;
                inherited.base_url = parent.base_url;
            }
        }
    }
    let config_dir = config_path.parent().unwrap_or(Path::new("."));
    if let Some(compiler_options) = value.get("compilerOptions") {
        if let Some(entries) = own_path_entries(compiler_options) {
            inherited.paths_dir = Some(config_dir.to_path_buf());
            inherited.entries = entries;
        }
        if let Some(base_url) = compiler_options.get("baseUrl").and_then(|v| v.as_str()) {
            inherited.base_url_dir = Some(config_dir.to_path_buf());
            inherited.base_url = Some(base_url.to_owned());
        }
    }
    stack.pop();
    Some(inherited)
}

#[expect(
    clippy::disallowed_types,
    reason = "serde_json object keys and string values are std String"
)]
fn own_path_entries(
    compiler_options: &serde_json::Value,
) -> Option<Vec<(std::string::String, std::string::String)>> {
    let paths = compiler_options.get("paths")?.as_object()?;
    let mut entries = Vec::new();
    for (pattern, targets) in paths {
        for target in targets.as_array().into_iter().flatten() {
            if let Some(target) = target.as_str() {
                entries.push((pattern.clone(), target.to_owned()));
            }
        }
    }
    Some(entries)
}

fn extend_specs(extends: &serde_json::Value) -> Vec<&str> {
    match extends {
        serde_json::Value::String(spec) => vec![spec.as_str()],
        serde_json::Value::Array(items) => items.iter().filter_map(|item| item.as_str()).collect(),
        _ => Vec::new(),
    }
}

// Use the same package exports, symlink resolution and path probes as
// project ownership. Alias reads are uncached and need no stamp collection.
struct EditorConfigHost;

impl CompilerConfigHost for EditorConfigHost {
    type Error = ();

    fn read_jsonc(&self, path: &Path) -> Result<serde_json::Value, ()> {
        let content = std::fs::read_to_string(path).map_err(|_| ())?;
        serde_json::from_str(&content)
            .or_else(|_| parse_jsonc_value(&content))
            .map_err(|_| ())
    }

    fn read_extends_package(
        &self,
        path: &Path,
    ) -> Option<vize_shared_lib::typescript_project::ConfigPackage> {
        self.observe(path);
        vize_shared_lib::typescript_project::ConfigPackage::read(path)
    }

    fn configuration_error(&self, _message: vize_shared_lib::String) {}
}

/// The project configs a solution-style shell references, in declaration
/// order; a `path` may name a config file or a directory.
pub(super) fn referenced_configs(config_path: &Path) -> Vec<PathBuf> {
    let Ok(value) = EditorConfigHost.read_jsonc(config_path) else {
        return Vec::new();
    };
    let Some(references) = value.get("references").and_then(|v| v.as_array()) else {
        return Vec::new();
    };
    let base = config_path.parent().unwrap_or(Path::new("."));
    references
        .iter()
        .filter_map(|reference| reference.get("path").and_then(|p| p.as_str()))
        .filter_map(|path| {
            let joined = base.join(path);
            if joined.is_file() {
                return Some(joined);
            }
            let as_directory = joined.join("tsconfig.json");
            as_directory.is_file().then_some(as_directory)
        })
        .collect()
}

#[cfg(test)]
#[expect(clippy::disallowed_macros, reason = "fixtures use format!")]
mod tests {
    use super::{MAX_CONFIG_LOADS, inherited_paths_within};
    use std::fs;

    #[test]
    fn a_plain_chain_reads_each_config_once() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        fs::write(root.join("a.json"), r#"{ "extends": "./b.json" }"#).unwrap();
        fs::write(root.join("b.json"), r#"{ "extends": ["./c.json"] }"#).unwrap();
        fs::write(
            root.join("c.json"),
            r#"{ "compilerOptions": { "paths": { "@/*": ["./src/*"] } } }"#,
        )
        .unwrap();

        let mut loads = 0;
        let inherited =
            inherited_paths_within(&root.join("a.json"), &mut Vec::new(), &mut loads).unwrap();
        assert_eq!(loads, 3);
        assert_eq!(
            inherited.entries,
            vec![("@/*".to_string(), "./src/*".to_string())]
        );
    }

    /// Forty levels that each name their parent twice would otherwise read
    /// the last config 2^40 times.
    #[test]
    fn repeated_parents_stop_at_the_load_budget() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        for level in 0..40 {
            let parent = level + 1;
            fs::write(
                root.join(format!("t{level}.json")),
                format!(r#"{{ "extends": ["./t{parent}.json", "./t{parent}.json"] }}"#),
            )
            .unwrap();
        }
        fs::write(
            root.join("t40.json"),
            r#"{ "compilerOptions": { "paths": { "@/*": ["./src/*"] } } }"#,
        )
        .unwrap();

        let mut loads = 0;
        let inherited =
            inherited_paths_within(&root.join("t0.json"), &mut Vec::new(), &mut loads).unwrap();
        assert_eq!(loads, MAX_CONFIG_LOADS);
        assert_eq!(
            inherited.entries,
            vec![("@/*".to_string(), "./src/*".to_string())]
        );
    }
}
