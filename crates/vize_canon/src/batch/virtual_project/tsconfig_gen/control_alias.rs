//! Exact path mappings that keep Canon's control files private.

use std::{borrow::Cow, path::Path};

use serde_json::{Map, Value};
use vize_carton::{FxHashSet, cstr};

use super::super::{
    AUTO_IMPORT_STUBS_FILE, MODULE_AUGMENTATION_STUBS_FILE, PACKAGE_BOUNDARY_FILE,
    SHARED_HELPERS_FILE, VUE_MODULE_STUBS_FILE,
};

const CONTROL_FILES: &[&str] = &[
    PACKAGE_BOUNDARY_FILE,
    "tsconfig.json",
    "tsconfig.options.json",
    "tsconfig.declaration.json",
    AUTO_IMPORT_STUBS_FILE,
    MODULE_AUGMENTATION_STUBS_FILE,
    VUE_MODULE_STUBS_FILE,
    SHARED_HELPERS_FILE,
];

/// Add exact real-tree mappings wherever a wildcard or exact user target would
/// otherwise expose a same-named control file at the virtual project root.
#[expect(clippy::disallowed_types, reason = "serde_json keys are std String")]
pub(super) fn protect_control_file_aliases(
    paths: &Map<std::string::String, Value>,
    remapped: &mut Map<std::string::String, Value>,
    project_prefix: &str,
    project_root: &Path,
    shared_helpers: &str,
) {
    let mut overrides = Vec::new();
    for (alias, targets) in paths {
        let Some(targets) = targets.as_array() else {
            continue;
        };
        for target in targets.iter().filter_map(Value::as_str) {
            let Some(target) = target_onto_project_root(target, project_root) else {
                continue;
            };
            for control_file in CONTROL_FILES
                .iter()
                .copied()
                .chain(std::iter::once(shared_helpers))
            {
                let Some(exact_alias) =
                    exact_alias_for_target(alias, &target, control_file, project_root)
                else {
                    continue;
                };
                if winning_alias(paths, &exact_alias) != Some(alias.as_str()) {
                    continue;
                }
                let Some(mapped) = remapped.get(alias).and_then(Value::as_array) else {
                    continue;
                };
                let capture = wildcard_capture(alias, &exact_alias);
                let targets = protected_targets(
                    mapped,
                    targets,
                    capture,
                    project_prefix,
                    project_root,
                    shared_helpers,
                );
                overrides.push((exact_alias, Value::Array(targets)));
            }
        }
    }

    for (alias, targets) in overrides {
        remapped.insert(alias, targets);
    }
}

fn wildcard_capture<'a>(alias: &str, specifier: &'a str) -> Option<&'a str> {
    let (prefix, suffix) = alias.split_once('*')?;
    specifier.strip_prefix(prefix)?.strip_suffix(suffix)
}

/// TypeScript ranks wildcard patterns by literal prefix length, keeping the
/// first pattern on a tie. A generated suffix-only wildcard cannot win that tie.
#[expect(clippy::disallowed_types, reason = "serde_json keys are std String")]
fn winning_alias<'a>(paths: &'a Map<String, Value>, specifier: &str) -> Option<&'a str> {
    if let Some((alias, _)) = paths.get_key_value(specifier) {
        return Some(alias);
    }
    let mut winner: Option<&str> = None;
    let mut prefix_length = 0;
    for alias in paths.keys() {
        if wildcard_capture(alias, specifier).is_some() {
            let length = alias.find('*')?;
            if winner.is_none() || length > prefix_length {
                winner = Some(alias);
                prefix_length = length;
            }
        }
    }
    winner
}

fn protected_targets(
    targets: &[Value],
    authored_targets: &[Value],
    capture: Option<&str>,
    project_prefix: &str,
    project_root: &Path,
    shared_helpers: &str,
) -> Vec<Value> {
    let authored = authored_targets
        .iter()
        .filter_map(|target| {
            let target = target.as_str()?;
            let expanded =
                capture.map_or_else(|| target.to_owned(), |value| target.replacen('*', value, 1));
            target_onto_project_root(&expanded, project_root).map(|path| {
                super::super::tsconfig_paths::normalize_path_lexically(Path::new(path.as_ref()))
            })
        })
        .collect::<FxHashSet<_>>();
    let mut seen = FxHashSet::default();
    targets
        .iter()
        .filter_map(|target| {
            let Some(target) = target.as_str() else {
                return Some(target.clone());
            };
            let expanded =
                capture.map_or_else(|| target.to_owned(), |value| target.replacen('*', value, 1));
            let relative = target_onto_project_root(&expanded, project_root);
            let normalized = relative
                .as_deref()
                .map(Path::new)
                .map(super::super::tsconfig_paths::normalize_path_lexically);
            // A wildcard's synthetic SFC fallback must not expose a control
            // file with an appended `.vue.ts`. An explicitly authored target
            // bearing that name still retains its original resolution order.
            if let Some(path) = normalized.as_deref()
                && !authored.contains(path)
                && path
                    .to_str()
                    .and_then(|path| path.strip_suffix(".vue.ts"))
                    .is_some_and(|path| is_control_file(Path::new(path), shared_helpers))
            {
                return None;
            }
            let control_file = normalized
                .as_deref()
                .filter(|path| is_control_file(path, shared_helpers));
            let target = match control_file {
                Some(path) => cstr!(
                    "{project_prefix}{}",
                    path.to_string_lossy().replace('\\', "/")
                )
                .into(),
                None => expanded,
            };
            seen.insert(super::super::tsconfig_paths::normalize_path_lexically(
                Path::new(&target),
            ))
            .then_some(Value::String(target))
        })
        .collect()
}

fn is_control_file(path: &Path, shared_helpers: &str) -> bool {
    CONTROL_FILES
        .iter()
        .any(|control| path == Path::new(control))
        || path == Path::new(shared_helpers)
}

// Mirror expansion also translates absolute in-project targets onto the root.
// Use the identical lexical boundary here; unrelated absolute targets remain
// direct authored imports and cannot expose a private mirror control.
fn target_onto_project_root<'a>(target: &'a str, project_root: &Path) -> Option<Cow<'a, str>> {
    let path = Path::new(target);
    if !path.is_absolute() {
        return Some(Cow::Borrowed(target));
    }
    let normalized = super::super::tsconfig_paths::normalize_path_lexically(path);
    let relative = normalized.strip_prefix(project_root).ok()?;
    Some(Cow::Owned(relative.to_string_lossy().replace('\\', "/")))
}

#[expect(clippy::disallowed_types, reason = "dependency API uses std String")]
fn exact_alias_for_target(
    alias: &str,
    target: &str,
    control_file: &str,
    project_root: &Path,
) -> Option<String> {
    if Path::new(target).is_absolute() {
        return None;
    }
    let target = target.strip_prefix("./").unwrap_or(target);
    let Some((prefix, suffix)) = target.split_once('*') else {
        return (target == control_file).then(|| alias.to_owned());
    };
    let relative;
    let capture = if let Some(capture) = control_file.strip_prefix(prefix) {
        capture.strip_suffix(suffix)?
    } else if prefix.ends_with('/') {
        let from =
            super::super::tsconfig_paths::normalize_path_lexically(&project_root.join(prefix));
        relative = super::remap::relative_path_from(&from, &project_root.join(control_file))
            .to_string_lossy()
            .replace('\\', "/");
        relative.strip_suffix(suffix)?
    } else {
        return None;
    };
    alias.contains('*').then(|| alias.replacen('*', capture, 1))
}

#[cfg(test)]
mod tests {
    use serde_json::{Map, Value, json};
    use std::path::Path;

    use super::protect_control_file_aliases;

    #[expect(clippy::disallowed_types, reason = "serde_json keys are std String")]
    fn protect(paths: Value) -> Map<std::string::String, Value> {
        let paths = paths.as_object().unwrap();
        let mut remapped = paths.clone();
        protect_control_file_aliases(
            paths,
            &mut remapped,
            "../../../",
            Path::new("/source"),
            "apps/web/__vize_helpers.d.ts",
        );
        remapped
    }

    #[test]
    fn root_wildcards_cannot_resolve_to_canon_control_files() {
        let protected = protect(json!({ "~/*": ["./*"], "@/*": ["*"] }));
        assert_eq!(
            protected["~/package.json"],
            json!(["../../../package.json"])
        );
        assert_eq!(
            protected["@/tsconfig.json"],
            json!(["../../../tsconfig.json"])
        );
    }

    #[test]
    fn exact_package_target_uses_the_real_project_file() {
        let protected = protect(json!({ "manifest": ["./package.json"] }));
        assert_eq!(protected["manifest"], json!(["../../../package.json"]));
    }

    #[test]
    fn parent_captures_in_json_aliases_keep_authored_data_inputs() {
        let protected = protect(json!({ "~/*": ["./src/*"], "fallback/*": ["src/*", "data/*"] }));
        assert_eq!(
            protected["~/../package.json"],
            json!(["../../../package.json"])
        );
        assert_eq!(
            protected["fallback/../package.json"],
            json!(["../../../package.json"])
        );
        assert!(!protected.contains_key("~/*.json"));
        let explicit = protect(json!({ "~/*": ["src/*"], "~/*.json": ["fixtures/*.json"] }));
        assert_eq!(explicit["~/*.json"], json!(["fixtures/*.json"]));
    }

    #[test]
    fn exact_control_guards_keep_authored_patterns_with_a_longer_prefix() {
        let protected = protect(json!({
            "~/*": ["src/*"],
            "~/../*": ["fixtures/*"],
            "~/../package.json": ["explicit.json"]
        }));
        assert_eq!(protected["~/../package.json"], json!(["explicit.json"]));
        let protected = protect(json!({ "~/*": ["src/*"], "~/../*": ["fixtures/*"] }));
        assert!(!protected.contains_key("~/../package.json"));
    }

    #[test]
    fn parent_control_guards_preserve_other_mirror_and_authored_fallbacks() {
        let paths = json!({ "data/*": ["preferred/sub/*", "src/*"] });
        let mut remapped = json!({ "data/*": [
            "./preferred/sub/*", "../../../preferred/sub/*",
            "./src/*", "../../../src/*",
            "./preferred/sub/*.vue.ts", "./src/*.vue.ts"
        ] })
        .as_object()
        .unwrap()
        .clone();
        protect_control_file_aliases(
            paths.as_object().unwrap(),
            &mut remapped,
            "../../../",
            Path::new("/source"),
            "__vize_helpers.d.ts",
        );
        assert_eq!(
            remapped["data/../package.json"],
            json!([
                "./preferred/sub/../package.json",
                "../../../preferred/sub/../package.json",
                "../../../package.json",
                "./preferred/sub/../package.json.vue.ts"
            ])
        );
    }

    #[test]
    fn control_guards_keep_explicit_vue_ts_fallback_targets() {
        let paths = json!({ "data/*": ["src/*", "package.json.vue.ts"] });
        let mut remapped = json!({ "data/*": [
            "./src/*", "../../../src/*",
            "./package.json.vue.ts", "../../../package.json.vue.ts", "./src/*.vue.ts"
        ] })
        .as_object()
        .unwrap()
        .clone();
        protect_control_file_aliases(
            paths.as_object().unwrap(),
            &mut remapped,
            "../../../",
            Path::new("/source"),
            "__vize_helpers.d.ts",
        );
        assert_eq!(
            remapped["data/../package.json"],
            json!([
                "../../../package.json",
                "./package.json.vue.ts",
                "../../../package.json.vue.ts"
            ])
        );
    }

    #[test]
    fn multiple_parent_captures_keep_distinct_external_fallback_depths() {
        for (authored, mapped, expected) in [
            (
                json!(["*", "nested/sub/*"]),
                json!([
                    "./*",
                    "../../../*",
                    "./nested/sub/*",
                    "../../../nested/sub/*",
                    "./*.vue.ts",
                    "./nested/sub/*.vue.ts"
                ]),
                json!([
                    "./../../package.json",
                    "../../../../../package.json",
                    "../../../package.json",
                    "./../../package.json.vue.ts"
                ]),
            ),
            (
                json!(["a/*", "nested/sub/*"]),
                json!([
                    "./a/*",
                    "../../../a/*",
                    "./nested/sub/*",
                    "../../../nested/sub/*",
                    "./a/*.vue.ts",
                    "./nested/sub/*.vue.ts"
                ]),
                json!([
                    "./a/../../package.json",
                    "../../../a/../../package.json",
                    "../../../package.json",
                    "./a/../../package.json.vue.ts"
                ]),
            ),
            (
                json!(["*", "nested/*", "nested/sub/*"]),
                json!([
                    "./*",
                    "../../../*",
                    "./nested/*",
                    "../../../nested/*",
                    "./nested/sub/*",
                    "../../../nested/sub/*",
                    "./*.vue.ts",
                    "./nested/*.vue.ts",
                    "./nested/sub/*.vue.ts"
                ]),
                json!([
                    "./../../package.json",
                    "../../../../../package.json",
                    "./nested/../../package.json",
                    "../../../nested/../../package.json",
                    "../../../package.json",
                    "./../../package.json.vue.ts",
                    "./nested/../../package.json.vue.ts"
                ]),
            ),
        ] {
            let paths = json!({ "data/*": authored });
            let mut remapped = json!({ "data/*": mapped }).as_object().unwrap().clone();
            protect_control_file_aliases(
                paths.as_object().unwrap(),
                &mut remapped,
                "../../../",
                Path::new("/source"),
                "__vize_helpers.d.ts",
            );
            assert_eq!(remapped["data/../../package.json"], expected);
        }
    }

    #[test]
    fn triple_parent_capture_keeps_the_external_first_target() {
        let paths = json!({ "data/*": ["*", "nested/sub/deep/*"] });
        let mut remapped = json!({ "data/*": [
            "./*", "../../../../*", "./nested/sub/deep/*", "../../../../nested/sub/deep/*",
            "./*.vue.ts", "./nested/sub/deep/*.vue.ts"
        ] })
        .as_object()
        .unwrap()
        .clone();
        // Keep the real-tree prefix distinct from the captured parent depth.
        protect_control_file_aliases(
            paths.as_object().unwrap(),
            &mut remapped,
            "../../../../",
            Path::new("/source"),
            "__vize_helpers.d.ts",
        );
        assert_eq!(
            remapped["data/../../../package.json"],
            json!([
                "./../../../package.json",
                "../../../../../../../package.json",
                "../../../../package.json",
                "./../../../package.json.vue.ts"
            ])
        );
    }

    #[test]
    fn explicit_aliases_and_unrelated_targets_are_unchanged() {
        let protected = protect(json!({
            "~/*": ["./*"],
            "~/package.json": ["fixtures/package.json"],
            "src/*": ["src/*"]
        }));
        assert_eq!(
            protected["~/package.json"],
            json!(["fixtures/package.json"])
        );
        assert_eq!(protected["src/*"], json!(["src/*"]));
    }

    #[test]
    fn nested_helpers_protect_wildcard_exact_absolute_targets_and_authored_priority() {
        let root = std::env::temp_dir().join("vize-helper-root");
        let foreign = std::env::temp_dir().join("vize-helper-other/apps/web/__vize_helpers.d.ts");
        let paths = json!({
            "private/*": ["apps/web/*"],
            "helper": ["./apps/web/__vize_helpers.d.ts"],
            "absolute": [root.join("apps/web/__vize_helpers.d.ts")],
            "authored/*": ["apps/web/*"],
            "authored/__vize_helpers.d.ts": ["apps/web/authored.ts"],
            "foreign": [foreign]
        });
        let paths = paths.as_object().unwrap();
        let mut protected = paths.clone();
        protect_control_file_aliases(
            paths,
            &mut protected,
            "../../../",
            &root,
            "apps/web/__vize_helpers.d.ts",
        );
        for alias in ["private/__vize_helpers.d.ts", "helper", "absolute"] {
            assert_eq!(
                protected[alias],
                json!(["../../../apps/web/__vize_helpers.d.ts"])
            );
        }
        assert_eq!(
            protected["authored/__vize_helpers.d.ts"],
            json!(["apps/web/authored.ts"])
        );
        assert_eq!(protected["foreign"], json!([foreign]));
    }
}
