//! Canon's runtime `vue` keeps the program package's declaration identity.

use std::path::{Path, PathBuf};

use crate::batch::VirtualProject;
use crate::batch::runtime_deps::with_test_env_overrides;

fn write(path: &Path, source: &str) {
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, source).unwrap();
}

fn package(dir: &Path, name: &str) {
    write(
        &dir.join("package.json"),
        &serde_json::json!({ "name": name, "types": "index.d.ts" }).to_string(),
    );
    write(
        &dir.join("index.d.ts"),
        "export interface Ref<T> { value: T }\n",
    );
}

fn link(source: &Path, target: &Path) {
    std::fs::create_dir_all(target.parent().unwrap()).unwrap();
    #[cfg(unix)]
    std::os::unix::fs::symlink(source, target).unwrap();
    #[cfg(windows)]
    std::os::windows::fs::symlink_dir(source, target).unwrap();
}

fn real(path: &Path) -> PathBuf {
    vize_carton::path::canonicalize_non_verbatim(path)
}

/// A pnpm workspace whose `vue` is installed only in the app package: the
/// workspace root holds the store, never a hoisted `vue` link.
fn pnpm_workspace(root: &Path) -> (PathBuf, PathBuf) {
    let store = root.join("node_modules/.pnpm/vue@3.5.41/node_modules");
    package(&store.join("vue"), "vue");
    package(&store.join("@vue/runtime-dom"), "@vue/runtime-dom");
    package(&store.join("@vue/runtime-core"), "@vue/runtime-core");
    let app = root.join("apps/web");
    link(&store.join("vue"), &app.join("node_modules/vue"));
    write(
        &app.join("app/composables/useCounter.ts"),
        "import { ref } from 'vue'\nexport const useCounter = () => ref(0)\n",
    );
    write(
        &app.join("app/composables/useApi.ts"),
        "import type { AppType } from '../../../api/src/app'\nexport const useApi = (): AppType => ({ ok: true })\n",
    );
    write(
        &root.join("apps/api/src/app.ts"),
        "export interface AppType { ok: true }\n",
    );
    (app, store)
}

fn materialized_vue(project_root: &Path, runtime_root: Option<&Path>) -> PathBuf {
    let mut project = VirtualProject::new(project_root).unwrap();
    if let Some(runtime_root) = runtime_root {
        project.set_runtime_root(runtime_root);
    }
    let sources = [
        "web/app/composables/useCounter.ts",
        "web/app/composables/useApi.ts",
        "api/src/app.ts",
    ];
    for source in sources {
        project.register_path(&project_root.join(source)).unwrap();
    }
    with_test_env_overrides(
        &[
            ("VIZE_VUE_PACKAGE", None),
            ("VIZE_VUE_NAMESPACE_PACKAGE", None),
            ("VIZE_VUE_RUNTIME_DOM_PACKAGE", None),
            ("VIZE_RUNTIME_NODE_MODULES", None),
            (
                "VIZE_TEST_WORKSPACE_NODE_MODULES",
                Some(Path::new("__none__")),
            ),
        ],
        || project.materialize().unwrap(),
    );
    project.virtual_root().join("node_modules")
}

#[test]
fn a_sibling_import_widening_the_root_keeps_the_package_vue_identity() {
    let temp = tempfile::tempdir().unwrap();
    let root = real(temp.path());
    let (app, store) = pnpm_workspace(&root);
    // The sibling import widens the program to `apps/`, which installs no
    // `vue`. The generated helpers resolve `vue` from the mirror root while
    // the app's sources resolve their own; both must reach one realpath.
    let modules = materialized_vue(&root.join("apps"), Some(&app.join(".nuxt")));

    assert_eq!(real(&modules.join("vue")), real(&store.join("vue")));
    assert_eq!(
        real(&modules.join("@vue/runtime-dom")),
        real(&store.join("@vue/runtime-dom"))
    );
    assert_eq!(
        real(&modules.join("@vue/runtime-core")),
        real(&store.join("@vue/runtime-core"))
    );
}

#[test]
fn without_a_runtime_root_the_widened_root_misses_the_package_vue() {
    let temp = tempfile::tempdir().unwrap();
    let root = real(temp.path());
    let (_, store) = pnpm_workspace(&root);
    let modules = materialized_vue(&root.join("apps"), None);

    assert_ne!(real(&modules.join("vue")), real(&store.join("vue")));
}
