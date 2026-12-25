use super::{CorsaBridge, CorsaBridgeConfig};
use corsa::runtime::block_on;
use std::path::{Path, PathBuf};

fn workspace_root() -> &'static Path {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .and_then(Path::parent)
        .expect("workspace root should exist")
}

fn native_checker() -> Option<PathBuf> {
    if std::env::var_os("VIZE_TEST_DISABLE_TSGO").is_some() {
        return None;
    }
    let path = std::env::var_os("CORSA_PATH")
        .map(PathBuf::from)
        .or_else(|| vize_corsa::resolver::discover_corsa_in_ancestors(workspace_root()))
        .filter(|path| path.is_file());
    assert!(
        path.is_some() || std::env::var_os("VIZE_TEST_REQUIRE_TSGO").is_none(),
        "VIZE_TEST_REQUIRE_TSGO is set, but no TypeScript 7/Corsa executable was found"
    );
    path
}

/// `vue` with the one signature the chained completion depends on.
fn write_vue_types(project_root: &Path) {
    let vue = project_root.join("node_modules/vue");
    std::fs::create_dir_all(&vue).unwrap();
    std::fs::write(
        vue.join("package.json"),
        r#"{"name":"vue","version":"3.5.0","types":"index.d.ts"}"#,
    )
    .unwrap();
    std::fs::write(
        vue.join("index.d.ts"),
        "export interface Ref<T> { value: T }\nexport declare function ref<T>(value: T): Ref<T>;\n",
    )
    .unwrap();
}

#[test]
fn corsa_bridge_completion_returns_inner_members_for_chained_ref_value() {
    // Guards the wired Corsa completion path: when the bridge is
    // initialized, `count.value.` must surface `number`'s inner members
    // (`toFixed`, `toString`), proving that completion is not silently
    // collapsing to the heuristic fallback.
    let Some(corsa_path) = native_checker() else {
        return;
    };
    let project = tempfile::tempdir().unwrap();
    let project_root = project.path().canonicalize().unwrap();
    std::fs::create_dir(project_root.join("src")).unwrap();
    write_vue_types(&project_root);
    std::fs::write(
        project_root.join("tsconfig.json"),
        r#"{"compilerOptions":{"strict":true,"target":"ES2022","module":"ESNext","moduleResolution":"bundler","noEmit":true},"include":["src/**/*"]}"#,
    )
    .unwrap();

    // Virtual TS shape that the editor completion path feeds to Corsa.
    let virtual_ts = "import { ref } from 'vue';\nconst count = ref(0);\ncount.value.\n";
    let virtual_path = project_root.join("src/App.vue.ts");
    std::fs::write(&virtual_path, virtual_ts).unwrap();

    let bridge = CorsaBridge::with_config(CorsaBridgeConfig {
        corsa_path: Some(corsa_path),
        working_dir: Some(project_root),
        timeout_ms: 30_000,
        ..Default::default()
    });
    let labels: Vec<std::string::String> = block_on(async {
        bridge.spawn().await.unwrap();
        let uri = bridge
            .open_or_update_virtual_document(&virtual_path.display().to_string(), virtual_ts)
            .await
            .unwrap();
        // Position of the caret right after the second `.` on line 2 (0-indexed):
        //   line 2: "count.value."
        //                       ^ character 12
        let items = bridge.completion(uri.as_str(), 2, 12).await.unwrap();
        bridge.shutdown().await.unwrap();
        items.into_iter().map(|item| item.label).collect()
    });
    for member in ["toFixed", "toString"] {
        assert!(
            labels.iter().any(|label| label == member),
            "expected `{member}` in Corsa completion labels for `count.value.`, got: {labels:?}"
        );
    }
}
