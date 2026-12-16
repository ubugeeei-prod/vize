//! Shared `tsconfig.json` `paths` reading for editor features (#3915, #3917).
//!
//! Anchoring matches the compiler's rule: the nearest `tsconfig.json` governs;
//! when it is a solution-style shell, the referenced project that owns the
//! source governs instead (#13090). A source no single referenced project
//! owns keeps the shell's own `paths`, then the first referenced project that
//! declares some. `extends` merges the way TypeScript merges it: a
//! later config replaces `paths` and `baseUrl` wholesale, and relative `paths`
//! targets resolve against the effective `baseUrl` when any config in the
//! chain declares one, otherwise against the directory of the config that
//! declared the winning `paths` map. Comment stripping is string-aware — every
//! `paths` pattern contains `/*` (`"@/*"`), so a stripper that ignores string
//! state destroys exactly the value these features need.
#![expect(
    clippy::disallowed_types,
    reason = "tower-lsp lsp_types take std String/HashMap values, built with to_string/format!"
)]

mod load;
use load::{inherited_paths, referenced_configs};
mod ownership;

use std::path::{Path, PathBuf};

use vize_l0::config::discovery::find_project_config;

/// The effective `paths` map for `source_path`: the directory targets resolve
/// against (`compilerOptions.baseUrl` when set, otherwise the declaring
/// config's own directory), and the (pattern, target) pairs spelled as written.
pub(crate) struct ProjectPaths {
    pub(crate) anchor: PathBuf,
    pub(crate) entries: Vec<(std::string::String, std::string::String)>,
}

pub(crate) fn project_paths(source_path: &Path) -> Option<ProjectPaths> {
    let shell = match find_project_config(source_path.parent()?, None, &["tsconfig.json"], |path| {
        Ok::<_, core::convert::Infallible>(path.is_file())
    }) {
        Ok(selected) => selected?,
        Err(never) => match never {},
    };
    if let Some(owner) = ownership::owning_reference(&shell, source_path) {
        return paths_of(&owner, &mut Vec::new());
    }
    let mut stack = Vec::new();
    if let Some(paths) = paths_of(&shell, &mut stack) {
        return Some(paths);
    }
    referenced_configs(&shell)
        .into_iter()
        .find_map(|referenced| paths_of(&referenced, &mut Vec::new()))
}

/// `paths` and `baseUrl` after an `extends` merge. Each anchor directory is
/// the config whose declaration survived, not the file that was asked for.
struct InheritedPaths {
    paths_dir: Option<PathBuf>,
    entries: Vec<(std::string::String, std::string::String)>,
    base_url_dir: Option<PathBuf>,
    base_url: Option<std::string::String>,
}

fn paths_of(config_path: &Path, stack: &mut Vec<PathBuf>) -> Option<ProjectPaths> {
    let inherited = inherited_paths(config_path, stack)?;
    if inherited.entries.is_empty() {
        return None;
    }
    // A relative target is resolved against the effective `baseUrl` when one
    // survived the merge, and against the winning `paths` map's directory
    // otherwise. Targets stay spelled as written; callers join them to `anchor`.
    let anchor = match (&inherited.base_url, &inherited.base_url_dir) {
        (Some(base_url), Some(dir)) => dir.join(base_url),
        _ => inherited.paths_dir?,
    };
    Some(ProjectPaths {
        anchor,
        entries: inherited.entries,
    })
}

#[cfg(test)]
mod tests {
    use std::fs;

    fn temp_dir() -> tempfile::TempDir {
        let base = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join("vize-tests");
        fs::create_dir_all(&base).unwrap();
        tempfile::tempdir_in(base).unwrap()
    }

    #[test]
    fn base_url_anchors_path_targets() {
        let dir = temp_dir();
        let root = dir.path();
        fs::create_dir_all(root.join("src")).unwrap();
        fs::write(
            root.join("tsconfig.json"),
            r#"{ "compilerOptions": { "baseUrl": "./src", "paths": { "@/*": ["*"] } } }"#,
        )
        .unwrap();
        let paths = super::project_paths(&root.join("src/App.vue")).unwrap();
        // `Path` equality normalizes the `.` away, so `<root>/./src` matches.
        assert_eq!(paths.anchor, root.join("src"));
        assert_eq!(
            paths.entries,
            vec![("@/*".to_string(), "*".to_string())],
            "targets stay spelled as written"
        );
    }

    #[test]
    fn config_directory_anchors_path_targets_without_base_url() {
        let dir = temp_dir();
        let root = dir.path();
        fs::create_dir_all(root.join("src")).unwrap();
        fs::write(
            root.join("tsconfig.json"),
            r#"{ "compilerOptions": { "paths": { "@/*": ["./src/*"] } } }"#,
        )
        .unwrap();
        let paths = super::project_paths(&root.join("src/App.vue")).unwrap();
        assert_eq!(paths.anchor, root);
    }

    #[test]
    fn trailing_commas_and_comments_still_yield_paths() {
        let dir = temp_dir();
        let root = dir.path();
        fs::create_dir_all(root.join("src")).unwrap();
        // Everything `tsc` tolerates at once: comments, and trailing commas in
        // the target array, the `paths` object, and `compilerOptions`.
        fs::write(
            root.join("tsconfig.json"),
            r#"{
  // aliases
  "compilerOptions": {
    "paths": {
      "@/*": ["./src/*",], /* block */
      "~/*": ["./src/*",],
    },
  },
}"#,
        )
        .unwrap();
        let paths = super::project_paths(&root.join("src/App.vue")).unwrap();
        assert_eq!(
            paths.entries,
            vec![
                ("@/*".to_string(), "./src/*".to_string()),
                ("~/*".to_string(), "./src/*".to_string()),
            ]
        );
    }

    #[test]
    fn comments_strip_without_touching_path_patterns() {
        let source = r#"{
  // line comment
  /* block "@/decoy" comment */
  "compilerOptions": { "paths": { "@/*": ["./src/*"] } }
}"#;
        let dir = temp_dir();
        fs::write(
            dir.path().join("tsconfig.json"),
            ["\u{feff}", source].concat(),
        )
        .unwrap();
        let paths = super::project_paths(&dir.path().join("App.vue")).unwrap();
        assert_eq!(
            paths.entries,
            vec![("@/*".to_owned(), "./src/*".to_owned())]
        );
    }

    #[test]
    fn extends_loads_paths_anchored_at_the_base_config() {
        let dir = temp_dir();
        let root = dir.path();
        fs::create_dir_all(root.join("src")).unwrap();
        fs::create_dir_all(root.join("gen")).unwrap();
        fs::write(
            root.join("gen/tsconfig.json"),
            r##"{ "compilerOptions": { "paths": { "#c/*": ["../src/*"] } } }"##,
        )
        .unwrap();
        fs::write(
            root.join("tsconfig.json"),
            r#"{ "extends": "./gen/tsconfig.json" }"#,
        )
        .unwrap();
        let paths = super::project_paths(&root.join("src/App.vue")).unwrap();
        assert_eq!(paths.anchor, root.join("gen"));
        assert_eq!(
            paths.entries,
            vec![("#c/*".to_string(), "../src/*".to_string())]
        );
    }

    #[test]
    fn editor_aliases_follow_the_export_and_recover_when_it_returns() {
        let dir = temp_dir();
        let root = dir.path();
        let package = root.join("node_modules/@scope/config");
        let configs = package.join("configs/vue3");
        let src = root.join("src/App.vue");
        fs::create_dir_all(&configs).unwrap();
        fs::create_dir_all(root.join("src")).unwrap();
        fs::write(
            root.join("tsconfig.json"),
            r#"{"extends":"@scope/config/vue3"}"#,
        )
        .unwrap();
        fs::write(package.join("package.json"),
            include_str!("../../../../tests/_fixtures/differential/typechecker/tsconfig-exported-subpath-13044/package.json.txt"),
        ).unwrap();
        fs::write(
            package.join("vue3.json"),
            r#"{"compilerOptions":{"paths":{"wrong/*":["*"]}}}"#,
        )
        .unwrap();
        let target = configs.join("tsconfig.json");
        let exported = r#"{"compilerOptions":{"paths":{"@/*":["./src/*"]}}}"#;
        fs::write(&target, exported).unwrap();
        let paths = super::project_paths(&src).unwrap();
        assert_eq!(
            paths.anchor,
            vize_l0::path::canonicalize_non_verbatim(&configs)
        );
        assert_eq!(
            paths.entries,
            vec![("@/*".to_owned(), "./src/*".to_owned())]
        );
        fs::remove_file(&target).unwrap();
        assert!(super::project_paths(&src).is_none());
        fs::write(&target, exported).unwrap();
        assert_eq!(super::project_paths(&src).unwrap().entries, paths.entries);
    }

    #[test]
    fn editor_aliases_follow_condition_order_and_explicit_blocks() {
        let dir = temp_dir();
        let root = dir.path();
        let src = root.join("src/App.vue");
        let package = root.join("node_modules/@scope/config");
        let manifest = package.join("package.json");
        fs::create_dir_all(root.join("src")).unwrap();
        fs::create_dir_all(package.join("configs/vue3")).unwrap();
        fs::write(
            root.join("tsconfig.json"),
            r#"{"extends":"@scope/config/vue3"}"#,
        )
        .unwrap();
        fs::write(
            package.join("configs/vue3/tsconfig.json"),
            r#"{"compilerOptions":{"paths":{"@/*":["./correct/*"]}}}"#,
        )
        .unwrap();
        fs::write(
            package.join("vue3.json"),
            r#"{"compilerOptions":{"paths":{"@/*":["./other/*"]}}}"#,
        )
        .unwrap();
        let targets = || super::project_paths(&src).unwrap().entries;
        fs::write(&manifest, r#"{"exports":{"./*":{"require":["./absent.json","./configs/*/tsconfig.json"],"default":"./*.json"}}}"#).unwrap();
        assert_eq!(
            targets(),
            vec![("@/*".to_owned(), "./correct/*".to_owned())]
        );
        fs::write(
            &manifest,
            r#"{"exports":{"./*":{"default":"./*.json","require":"./configs/*/tsconfig.json"}}}"#,
        )
        .unwrap();
        assert_eq!(targets(), vec![("@/*".to_owned(), "./other/*".to_owned())]);
        fs::write(
            &manifest,
            r#"{"exports":{"./*":{"types":null,"default":"./*.json"}}}"#,
        )
        .unwrap();
        assert!(super::project_paths(&src).is_none());
    }

    #[test]
    fn child_paths_replace_extended_paths() {
        let dir = temp_dir();
        let root = dir.path();
        fs::create_dir_all(root.join("src")).unwrap();
        fs::write(
            root.join("base.json"),
            r##"{ "compilerOptions": { "paths": { "#c/*": ["../src/*"] } } }"##,
        )
        .unwrap();
        fs::write(
            root.join("tsconfig.json"),
            r#"{ "extends": "./base.json", "compilerOptions": { "paths": { "@/*": ["./src/*"] } } }"#,
        )
        .unwrap();
        let paths = super::project_paths(&root.join("src/App.vue")).unwrap();
        assert_eq!(paths.anchor, root);
        assert_eq!(
            paths.entries,
            vec![("@/*".to_string(), "./src/*".to_string())]
        );
    }

    #[test]
    fn child_base_url_reanchors_inherited_paths() {
        let dir = temp_dir();
        let root = dir.path();
        fs::create_dir_all(root.join("src")).unwrap();
        fs::write(
            root.join("base.json"),
            r#"{ "compilerOptions": { "paths": { "@/*": ["*"] } } }"#,
        )
        .unwrap();
        fs::write(
            root.join("tsconfig.json"),
            r#"{ "extends": "./base.json", "compilerOptions": { "baseUrl": "./src" } }"#,
        )
        .unwrap();
        let paths = super::project_paths(&root.join("src/App.vue")).unwrap();
        assert_eq!(paths.anchor, root.join("src"));
        assert_eq!(paths.entries, vec![("@/*".to_string(), "*".to_string())]);
    }

    #[test]
    fn later_extends_array_entry_replaces_earlier_paths() {
        let dir = temp_dir();
        let root = dir.path();
        fs::create_dir_all(root.join("src")).unwrap();
        fs::write(
            root.join("first.json"),
            r#"{ "compilerOptions": { "paths": { "@/*": ["./src/*"] } } }"#,
        )
        .unwrap();
        fs::write(
            root.join("second.json"),
            r##"{ "compilerOptions": { "paths": { "#c/*": ["./src/*"] } } }"##,
        )
        .unwrap();
        fs::write(
            root.join("tsconfig.json"),
            r#"{ "extends": ["./first.json", "./second.json"] }"#,
        )
        .unwrap();
        let paths = super::project_paths(&root.join("src/App.vue")).unwrap();
        assert_eq!(
            paths.entries,
            vec![("#c/*".to_string(), "./src/*".to_string())]
        );
    }

    #[test]
    fn extends_cycle_keeps_the_paths_outside_the_loop() {
        let dir = temp_dir();
        let root = dir.path();
        fs::create_dir_all(root.join("src")).unwrap();
        fs::write(root.join("a.json"), r#"{ "extends": "./b.json" }"#).unwrap();
        fs::write(
            root.join("b.json"),
            r##"{ "extends": "./a.json", "compilerOptions": { "paths": { "#c/*": ["./src/*"] } } }"##,
        )
        .unwrap();
        fs::write(root.join("tsconfig.json"), r#"{ "extends": "./a.json" }"#).unwrap();
        let paths = super::project_paths(&root.join("src/App.vue")).unwrap();
        assert_eq!(paths.anchor, root);
        assert_eq!(
            paths.entries,
            vec![("#c/*".to_string(), "./src/*".to_string())]
        );
    }

    #[test]
    fn package_extends_loads_paths_from_node_modules() {
        let dir = temp_dir();
        let root = dir.path();
        let package = root.join("node_modules/@scope/pkg");
        fs::create_dir_all(root.join("src")).unwrap();
        fs::create_dir_all(&package).unwrap();
        fs::write(
            package.join("tsconfig.json"),
            r##"{ "compilerOptions": { "paths": { "#c/*": ["../../src/*"] } } }"##,
        )
        .unwrap();
        fs::write(
            root.join("tsconfig.json"),
            r#"{ "extends": "@scope/pkg/tsconfig.json" }"#,
        )
        .unwrap();
        let paths = super::project_paths(&root.join("src/App.vue")).unwrap();
        assert_eq!(paths.anchor, package);
        assert_eq!(
            paths.entries,
            vec![("#c/*".to_string(), "../../src/*".to_string())]
        );
    }

    #[test]
    fn solution_selects_the_referenced_project_that_owns_the_source() {
        let dir = temp_dir();
        let root = dir.path();
        fs::create_dir_all(root.join("src")).unwrap();
        fs::create_dir_all(root.join("config")).unwrap();
        // The node project comes first and declares a conflicting `@/*`.
        fs::write(
            root.join("tsconfig.json"),
            r#"{ "files": [], "references": [{ "path": "./tsconfig.node.json" }, { "path": "./tsconfig.app.json" }] }"#,
        )
        .unwrap();
        fs::write(
            root.join("tsconfig.node.json"),
            r#"{ "compilerOptions": { "paths": { "@/*": ["./node/*"] } }, "include": ["vite.config.*"] }"#,
        )
        .unwrap();
        fs::write(
            root.join("config/tsconfig.base.json"),
            r#"{ "compilerOptions": { "paths": { "@/*": ["../src/*"] } } }"#,
        )
        .unwrap();
        fs::write(
            root.join("tsconfig.app.json"),
            r#"{ "extends": "./config/tsconfig.base.json", "include": ["src/**/*.vue"] }"#,
        )
        .unwrap();

        let app = super::project_paths(&root.join("src/App.vue")).unwrap();
        assert_eq!(app.anchor, root.join("config"));
        assert_eq!(
            app.entries,
            vec![("@/*".to_string(), "../src/*".to_string())]
        );
        let node = super::project_paths(&root.join("vite.config.ts")).unwrap();
        assert_eq!(node.anchor, root);
        assert_eq!(
            node.entries,
            vec![("@/*".to_string(), "./node/*".to_string())]
        );
    }

    #[cfg(unix)]
    #[test]
    fn a_symlinked_source_directory_stays_owned_by_its_including_project() {
        let dir = temp_dir();
        let root = dir.path().join("app");
        let shared = dir.path().join("shared/src");
        fs::create_dir_all(&root).unwrap();
        fs::create_dir_all(shared.join("nested")).unwrap();
        fs::write(shared.join("App.vue"), "<template />\n").unwrap();
        fs::write(shared.join("nested/Deep.vue"), "<template />\n").unwrap();
        std::os::unix::fs::symlink(&shared, root.join("src")).unwrap();
        fs::write(
            root.join("tsconfig.json"),
            r#"{ "files": [], "references": [{ "path": "./tsconfig.node.json" }, { "path": "./tsconfig.app.json" }] }"#,
        )
        .unwrap();
        fs::write(
            root.join("tsconfig.node.json"),
            r#"{ "compilerOptions": { "paths": { "@/*": ["./node/*"] } }, "include": ["vite.config.*"] }"#,
        )
        .unwrap();
        fs::write(
            root.join("tsconfig.app.json"),
            r#"{ "compilerOptions": { "paths": { "@/*": ["./src/*"] } }, "include": ["src/**/*.vue"] }"#,
        )
        .unwrap();

        for source in ["src/App.vue", "src/nested/Deep.vue"] {
            let paths = super::project_paths(&root.join(source)).unwrap();
            assert_eq!(paths.anchor, root, "{source}");
            assert_eq!(
                paths.entries,
                vec![("@/*".to_string(), "./src/*".to_string())],
                "{source}"
            );
        }

        // The captured graph is reused only while its configs are unchanged.
        fs::write(
            root.join("tsconfig.app.json"),
            r#"{ "compilerOptions": { "paths": { "@/*": ["./src/*"] } }, "include": [] }"#,
        )
        .unwrap();
        let unowned = super::project_paths(&root.join("src/App.vue")).unwrap();
        assert_eq!(
            unowned.entries,
            vec![("@/*".to_string(), "./node/*".to_string())]
        );
    }

    #[cfg(unix)]
    #[test]
    fn retargeting_a_symlinked_directory_selects_the_owner_again() {
        let dir = temp_dir();
        let root = dir.path();
        for owned in ["app-src", "node-src"] {
            fs::create_dir_all(root.join(owned)).unwrap();
            fs::write(root.join(owned).join("App.vue"), "<template />\n").unwrap();
        }
        fs::write(
            root.join("tsconfig.json"),
            r#"{ "files": [], "references": [{ "path": "./tsconfig.node.json" }, { "path": "./tsconfig.app.json" }] }"#,
        )
        .unwrap();
        fs::write(
            root.join("tsconfig.node.json"),
            r#"{ "compilerOptions": { "paths": { "@/*": ["./node-src/*"] } }, "include": ["node-src/**/*.vue"] }"#,
        )
        .unwrap();
        fs::write(
            root.join("tsconfig.app.json"),
            r#"{ "compilerOptions": { "paths": { "@/*": ["./app-src/*"] } }, "include": ["app-src/**/*.vue"] }"#,
        )
        .unwrap();
        let link = root.join("current");
        let entries = |target: &str| {
            let _ = fs::remove_file(&link);
            std::os::unix::fs::symlink(root.join(target), &link).unwrap();
            super::project_paths(&link.join("App.vue")).unwrap().entries
        };
        assert_eq!(
            entries("app-src"),
            vec![("@/*".to_string(), "./app-src/*".to_string())]
        );
        assert_eq!(
            entries("node-src"),
            vec![("@/*".to_string(), "./node-src/*".to_string())]
        );
    }
}
