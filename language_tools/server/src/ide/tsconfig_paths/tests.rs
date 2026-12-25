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
        include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/../../tests/_fixtures/differential/typechecker/tsconfig-exported-subpath-13044/package.json.txt")),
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
        vize_shared_lib::path::canonicalize_non_verbatim(&configs)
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
