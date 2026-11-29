//! Shared imports must resolve from each Vue source, not just its tsconfig.
#![expect(clippy::unwrap_used, reason = "fixture assertions panic")]

use std::path::{Path, PathBuf};

use serde_json::{Value, json};

use super::helper_abi_fixture::{InstalledSdk, Mode, SOURCE, copy_declarations};
use super::project::{OpenProjectParams, ProjectSettings, resolve_open_project};
use super::test_support::{
    exchange, frames, initialize_request, open_project_request, transform_request,
};

const OPTIONS_SOURCE: &str = r#"<script lang="ts">
import { defineComponent } from 'vue';
import Child from './Child.vue';
export default defineComponent({
  components: { Child },
  data() { return { count: 1 }; },
});
</script><template><Child :label="String(count)" @click="count++" /></template>"#;

fn directory(path: &Path) {
    std::fs::create_dir_all(path).unwrap();
}

fn vue(path: &Path) {
    directory(path);
    std::fs::write(path.join("package.json"), "{}").unwrap();
}

fn source(sdk: &InstalledSdk, relative: &str) -> PathBuf {
    let file = sdk._directory.path().join(relative);
    directory(file.parent().unwrap());
    std::fs::write(&file, SOURCE).unwrap();
    file
}

fn open(sdk: &InstalledSdk, options: Value) -> Value {
    let mut request = open_project_request(2, Value::Null, options);
    request["params"]["configFileName"] = json!(sdk.config);
    request
}

fn settings(sdk: &InstalledSdk, options: Value) -> ProjectSettings {
    let params: OpenProjectParams =
        serde_json::from_value(open(sdk, options)["params"].clone()).unwrap();
    resolve_open_project(&params, None).unwrap().0
}

fn separate_config(sdk: &mut InstalledSdk) {
    let config = sdk._directory.path().join("tools/tsconfig.json");
    directory(config.parent().unwrap());
    std::fs::rename(&sdk.config, &config).unwrap();
    sdk.config = config;
}

fn config_only_sdk() -> InstalledSdk {
    let mut sdk = InstalledSdk::new();
    separate_config(&mut sdk);
    let tools = sdk.config.parent().unwrap();
    let package = tools.join("node_modules/vize");
    directory(package.parent().unwrap());
    std::fs::rename(&sdk.package, &package).unwrap();
    sdk.package = package;
    std::fs::rename(
        sdk._directory.path().join("node_modules/vue"),
        tools.join("node_modules/vue"),
    )
    .unwrap();
    sdk
}

#[test]
fn config_only_sdk_cannot_emit_unreachable_imports_for_the_sibling_app() {
    let sdk = config_only_sdk();
    let tools = sdk.config.parent().unwrap();
    vue(&sdk._directory.path().join("app/node_modules/vue"));
    let app = source(&sdk, "app/src/App.vue");
    std::fs::write(app.with_file_name("Child.vue"), "<script lang=\"ts\">import { defineComponent } from 'vue'; export default defineComponent({ props: { label: String } });</script><template><button>{{ label }}</button></template>").unwrap();
    // The installed SDK remains qualified at the config; only the source's
    // reachability is different. Compare both complete lowering packets.
    sdk.assert_projection_at(&tools.join("Options.vue"), SOURCE, Mode::Shared, json!({}));
    sdk.assert_projection_at(&app, OPTIONS_SOURCE, Mode::Inline, json!({}));
}

#[test]
fn a_closer_foreign_sdk_cannot_borrow_the_config_sdk_abi() {
    let sdk = InstalledSdk::new();
    let file = source(&sdk, "app/nested/Options.vue");
    let foreign = file.parent().unwrap().join("node_modules/vize");
    directory(&foreign);
    copy_declarations(&sdk.package, &foreign);
    std::fs::copy(
        sdk.package.join("package.json"),
        foreign.join("package.json"),
    )
    .unwrap();
    sdk.assert_projection_at(&file, SOURCE, Mode::Inline, json!({}));
}

#[test]
fn closer_manifestless_packages_cannot_borrow_an_ancestor_identity() {
    for package in ["vize", "vue"] {
        let sdk = InstalledSdk::new();
        let file = source(&sdk, "app/nested/Options.vue");
        let foreign = file.parent().unwrap().join("node_modules").join(package);
        directory(&foreign);
        // Node can load these declarations without a manifest. The absence of
        // package.json must not make the lookup jump to the qualified parent.
        let declaration = if package == "vize" {
            "virtual-ts.d.ts"
        } else {
            "index.d.ts"
        };
        std::fs::write(foreign.join(declaration), "export {};\n").unwrap();
        sdk.assert_projection_at(&file, SOURCE, Mode::Inline, json!({}));
    }
}

#[test]
fn a_source_owned_vue_directory_must_match_the_qualified_vue() {
    let sdk = InstalledSdk::new();
    let file = source(&sdk, "app/nested/Options.vue");
    vue(&file.parent().unwrap().join("node_modules/vue"));
    sdk.assert_projection_at(&file, SOURCE, Mode::Inline, json!({}));
}

#[test]
fn one_open_project_selects_shared_and_inline_packets_per_source() {
    let sdk = InstalledSdk::new();
    let shared = source(&sdk, "app/Shared.vue");
    let inline = source(&sdk, "app/nested/Inline.vue");
    vue(&inline.parent().unwrap().join("node_modules/vue"));
    let request = |id, file: &Path| {
        let mut request = transform_request(id, SOURCE);
        request["params"]["fileName"] = json!(file);
        request
    };
    let responses = exchange(&frames(&[
        initialize_request(),
        open(&sdk, json!({})),
        request(3, &shared),
        request(4, &inline),
        request(5, &shared),
    ]));
    for (index, id, file, mode) in [
        (2, 3, &shared, Mode::Shared),
        (3, 4, &inline, Mode::Inline),
        (4, 5, &shared, Mode::Shared),
    ] {
        let expected = sdk.expected_projection_at(file, SOURCE, mode, json!({}));
        assert_eq!(
            responses[index],
            json!({"id":id,"jsonrpc":"2.0","result":expected})
        );
    }
}

#[test]
fn source_lookups_notice_new_and_removed_closer_packages_without_reopening() {
    let sdk = InstalledSdk::new();
    let file = source(&sdk, "app/nested/Options.vue");
    let settings = settings(&sdk, json!({}));
    let authority = settings.source_helpers.as_ref().unwrap();
    assert!(authority.admits(&file));
    let foreign_vue = file.parent().unwrap().join("node_modules/vue");
    vue(&foreign_vue);
    assert!(!authority.admits(&file));
    std::fs::remove_dir_all(&foreign_vue).unwrap();
    assert!(authority.admits(&file));
    let foreign_sdk = file.parent().unwrap().join("node_modules/vize");
    directory(&foreign_sdk);
    std::fs::copy(
        sdk.package.join("package.json"),
        foreign_sdk.join("package.json"),
    )
    .unwrap();
    assert!(!authority.admits(&file));
    std::fs::remove_dir_all(&foreign_sdk).unwrap();
    assert!(authority.admits(&file));
    assert!(!authority.admits(Path::new("Options.vue")));
}

#[test]
fn source_only_sdk_keeps_the_existing_inline_fallback() {
    let mut sdk = InstalledSdk::new();
    separate_config(&mut sdk);
    let package = sdk._directory.path().join("app/node_modules/vize");
    directory(package.parent().unwrap());
    std::fs::rename(&sdk.package, &package).unwrap();
    sdk.package = package;
    let file = source(&sdk, "app/Options.vue");
    // Source-only ABI qualification needs a different watch lifecycle. This
    // bounded repair never grants it by borrowing an unqualified package.
    sdk.assert_projection_at(&file, SOURCE, Mode::Inline, json!({}));
    assert!(settings(&sdk, json!({})).source_helpers.is_none());
}

#[cfg(unix)]
#[test]
fn source_sdk_symlinks_share_only_the_same_physical_package() {
    let sdk = InstalledSdk::new();
    let file = source(&sdk, "app/nested/Options.vue");
    let link = file.parent().unwrap().join("node_modules/vize");
    directory(link.parent().unwrap());
    std::os::unix::fs::symlink(&sdk.package, &link).unwrap();
    for options in [json!({}), json!({"preserveSymlinks":true})] {
        sdk.assert_projection_at(&file, SOURCE, Mode::Shared, options);
    }
}

#[cfg(unix)]
#[test]
fn an_sdk_below_a_node_modules_ancestor_is_not_reachable() {
    let sdk = config_only_sdk();
    let file = source(&sdk, "app/node_modules/component/App.vue");
    let root = sdk._directory.path();
    let ignored = root.join("app/node_modules/node_modules/vize");
    directory(ignored.parent().unwrap());
    std::os::unix::fs::symlink(&sdk.package, ignored).unwrap();
    // Vue itself is reachable through the legitimate parent; only the SDK
    // link is in a location TypeScript never probes.
    std::os::unix::fs::symlink(
        sdk.config.parent().unwrap().join("node_modules/vue"),
        root.join("app/node_modules/vue"),
    )
    .unwrap();
    for options in [json!({}), json!({"preserveSymlinks":true})] {
        sdk.assert_projection_at(&file, SOURCE, Mode::Inline, options);
    }
}

#[cfg(unix)]
#[test]
fn a_vue_below_a_node_modules_ancestor_is_not_reachable() {
    let sdk = config_only_sdk();
    let file = source(&sdk, "app/node_modules/component/App.vue");
    let root = sdk._directory.path();
    let ignored = root.join("app/node_modules/node_modules/vue");
    directory(ignored.parent().unwrap());
    std::os::unix::fs::symlink(
        sdk.config.parent().unwrap().join("node_modules/vue"),
        ignored,
    )
    .unwrap();
    // The SDK is reachable. The ignored Vue link must not supply its identity.
    std::os::unix::fs::symlink(&sdk.package, root.join("app/node_modules/vize")).unwrap();
    for options in [json!({}), json!({"preserveSymlinks":true})] {
        sdk.assert_projection_at(&file, SOURCE, Mode::Inline, options);
    }
}

#[cfg(unix)]
#[test]
fn skipped_foreign_packages_do_not_hide_the_legitimate_parent() {
    let sdk = InstalledSdk::new();
    let file = source(&sdk, "app/node_modules/component/App.vue");
    let ignored = sdk._directory.path().join("app/node_modules/node_modules");
    for package in ["vize", "vue"] {
        vue(&ignored.join(package));
    }
    for options in [json!({}), json!({"preserveSymlinks":true})] {
        sdk.assert_projection_at(&file, SOURCE, Mode::Shared, options);
    }
}

#[cfg(unix)]
#[test]
fn dangling_closer_sdk_links_do_not_borrow_the_installed_parent() {
    let sdk = InstalledSdk::new();
    let file = source(&sdk, "app/nested/Options.vue");
    let link = file.parent().unwrap().join("node_modules/vize");
    directory(link.parent().unwrap());
    std::os::unix::fs::symlink(sdk._directory.path().join("missing-sdk"), &link).unwrap();
    sdk.assert_projection_at(&file, SOURCE, Mode::Inline, json!({}));
}

#[cfg(unix)]
#[test]
fn shared_manifest_symlinks_do_not_merge_source_vue_directories() {
    let sdk = InstalledSdk::new();
    let file = source(&sdk, "app/nested/Options.vue");
    let foreign = file.parent().unwrap().join("node_modules/vue");
    directory(&foreign);
    std::os::unix::fs::symlink(
        sdk._directory.path().join("node_modules/vue/package.json"),
        foreign.join("package.json"),
    )
    .unwrap();
    sdk.assert_projection_at(&file, SOURCE, Mode::Inline, json!({}));
}
