use std::time::Instant;

use serde_json::{Value, json};
use vize_shared_lib::cstr;

use super::helper_abi::INSTALLS_MAX_AGE;
use super::helper_abi_fixture::{InstalledSdk, Mode};

#[test]
fn qualified_vize_package_enables_shared_component_attribute_helpers() {
    let sdk = InstalledSdk::new();
    std::fs::remove_file(sdk.package.join("virtual-ts-checker.d.ts")).unwrap();
    sdk.assert_projection(Mode::Core);
}

#[test]
fn mismatched_project_and_helper_vue_packages_keep_transforms_self_contained() {
    let sdk = InstalledSdk::new();
    let vue = sdk.config.parent().unwrap().join("node_modules/vue");
    std::fs::create_dir_all(&vue).unwrap();
    std::fs::write(vue.join("package.json"), "{}").unwrap();
    sdk.assert_projection(Mode::Inline);
}

#[test]
fn core_sharing_survives_without_the_optional_program_module() {
    let sdk = InstalledSdk::new();
    std::fs::remove_file(sdk.package.join("virtual-ts-checker.d.ts")).unwrap();
    sdk.assert_projection_of(
        "<template><main data-test-id=\"shared\" /></template>",
        Mode::Core,
        json!({}),
    );
}

#[test]
fn legacy_or_incomplete_helper_packages_use_embedded_types() {
    for stage in 0..3 {
        let sdk = InstalledSdk::new();
        if stage < 2 {
            for extension in ["ts", "mts", "cts"] {
                std::fs::write(
                    sdk.package
                        .join(cstr!("content-mapper-helpers.d.{extension}").as_str()),
                    "export {};\n",
                )
                .unwrap();
            }
        }
        if stage == 0 {
            std::fs::remove_file(sdk.package.join("generated/content-mapper-types.d.ts")).unwrap();
        } else if stage == 2 {
            let manifest = sdk.package.join("package.json");
            let mut value: Value =
                serde_json::from_slice(&std::fs::read(&manifest).unwrap()).unwrap();
            value["exports"]
                .as_object_mut()
                .unwrap()
                .remove("./content-mapper-helpers");
            std::fs::write(manifest, serde_json::to_vec(&value).unwrap()).unwrap();
        }
        sdk.assert_projection(Mode::Inline);
    }
}

#[test]
fn installed_virtual_module_points_helpers_at_the_package() {
    let sdk = InstalledSdk::new();
    sdk.assert_projection_of("<template><main /></template>", Mode::Shared, json!({}));
}

#[test]
fn files_outside_the_sdk_lookup_scope_keep_helpers_inline() {
    let sdk = InstalledSdk::new();
    let root = sdk._directory.path();
    let source = "<template><main /></template>";
    for (file, mode) in [
        (root.join("app/src/App.vue"), Mode::Shared),
        (root.join("lib/App.vue"), Mode::Shared),
        (root.parent().unwrap().join("app/src/App.vue"), Mode::Inline),
    ] {
        sdk.assert_projection_at(&file, source, mode, json!({}));
    }
}

/// The project's `vue` is a link to the one beside the SDK, as in a pnpm
/// workspace: a file outside the project still imports that same package.
#[cfg(unix)]
#[test]
fn files_reaching_the_project_vue_by_another_path_share_unless_symlinks_are_preserved() {
    let sdk = InstalledSdk::new();
    let root = sdk._directory.path();
    let project_vue = sdk.config.parent().unwrap().join("node_modules/vue");
    std::fs::create_dir_all(project_vue.parent().unwrap()).unwrap();
    std::os::unix::fs::symlink(root.join("node_modules/vue"), project_vue).unwrap();
    let source = "<template><main /></template>";
    for (file, preserve_symlinks, mode) in [
        (root.join("app/src/App.vue"), false, Mode::Shared),
        (root.join("lib/App.vue"), false, Mode::Shared),
        (root.join("app/src/App.vue"), true, Mode::Shared),
        (root.join("lib/App.vue"), true, Mode::Inline),
    ] {
        let options = json!({ "preserveSymlinks": preserve_symlinks });
        sdk.assert_projection_at(&file, source, mode, options);
    }
}

/// A nearer install wins over the one the tsconfig's lookup admitted, with
/// or without a manifest: its declarations are not the qualified ones.
#[test]
fn files_below_a_nearer_sdk_or_vue_install_keep_helpers_inline() {
    for (package, manifest) in [("vize", true), ("vue", true), ("vize", false)] {
        let sdk = InstalledSdk::new();
        let packages = sdk.config.parent().unwrap().join("packages");
        let nearer = packages.join("pinned/node_modules").join(package);
        std::fs::create_dir_all(&nearer).unwrap();
        if manifest {
            std::fs::write(nearer.join("package.json"), "{}").unwrap();
        }
        let source = "<template><main /></template>";
        for (file, mode) in [
            (packages.join("pinned/src/App.vue"), Mode::Inline),
            (packages.join("plain/src/App.vue"), Mode::Shared),
        ] {
            sdk.assert_projection_at(&file, source, mode, json!({}));
        }
    }
}

/// A workspace sibling outside the project reaches both admitted packages
/// through its own links.
#[cfg(unix)]
#[test]
fn a_sibling_linking_both_admitted_packages_shares_unless_symlinks_are_preserved() {
    let sdk = InstalledSdk::new();
    let root = sdk._directory.path();
    let workspace = tempfile::tempdir().unwrap();
    let sibling = workspace.path().join("packages/ui");
    std::fs::create_dir_all(sibling.join("node_modules")).unwrap();
    for package in ["vize", "vue"] {
        std::os::unix::fs::symlink(
            root.join("node_modules").join(package),
            sibling.join("node_modules").join(package),
        )
        .unwrap();
    }
    let file = sibling.join("src/App.vue");
    let source = "<template><main /></template>";
    sdk.assert_projection_at(&file, source, Mode::Shared, json!({}));
    let preserved = json!({ "preserveSymlinks": true });
    sdk.assert_projection_at(&file, source, Mode::Inline, preserved);
}

#[cfg(unix)]
#[test]
fn a_nearer_link_to_the_admitted_package_shares_unless_symlinks_are_preserved() {
    for package in ["vize", "vue"] {
        let sdk = InstalledSdk::new();
        let root = sdk._directory.path();
        let linked = sdk.config.parent().unwrap().join("packages/linked");
        std::fs::create_dir_all(linked.join("node_modules")).unwrap();
        std::os::unix::fs::symlink(
            root.join("node_modules").join(package),
            linked.join("node_modules").join(package),
        )
        .unwrap();
        let file = linked.join("src/App.vue");
        let source = "<template><main /></template>";
        sdk.assert_projection_at(&file, source, Mode::Shared, json!({}));
        sdk.assert_projection_at(
            &file,
            source,
            Mode::Inline,
            json!({ "preserveSymlinks": true }),
        );
    }
}

/// A burst of transforms reuses a directory's installs; a nearer one that
/// appears is seen once they expire or the project is reopened.
#[test]
fn a_nearer_install_that_appears_is_seen_once_the_known_installs_expire() {
    let sdk = InstalledSdk::new();
    let scope = || {
        super::helper_abi::installed_helpers(&sdk.config, &json!({}))
            .scope
            .unwrap()
    };
    let opened = scope();
    let package = sdk.config.parent().unwrap().join("packages/pinned");
    let file = package.join("src/App.vue");
    let sibling = package.join("src/parts/Part.vue");
    let start = Instant::now();
    assert!(opened.admits_at(&file, start));

    let nearer = package.join("node_modules/vize");
    std::fs::create_dir_all(&nearer).unwrap();
    std::fs::write(nearer.join("package.json"), "{}").unwrap();
    assert!(opened.admits_at(&file, start));
    // A directory first asked later does not extend what its ancestor knows.
    let later = start + INSTALLS_MAX_AGE / 2;
    assert!(opened.admits_at(&sibling, later));
    let expired = start + INSTALLS_MAX_AGE;
    assert!(!opened.admits_at(&sibling, expired));
    assert!(!opened.admits_at(&file, expired));
    assert!(!scope().admits_at(&file, start));
}

#[test]
fn sdk_without_its_vue_peer_reports_the_installation_problem_and_recovers() {
    let sdk = InstalledSdk::new();
    let shared_vue = sdk._directory.path().join("node_modules/vue");
    let project_vue = sdk.config.parent().unwrap().join("node_modules/vue");
    std::fs::create_dir_all(project_vue.parent().unwrap()).unwrap();
    std::fs::rename(&shared_vue, &project_vue).unwrap();

    let opened = sdk.open_result();
    let diagnostics = opened["optionDiagnostics"].as_array().unwrap();
    assert_eq!(diagnostics.len(), 1);
    assert_eq!(diagnostics[0]["code"], 4);
    assert_eq!(diagnostics[0]["path"], json!([]));
    let message = diagnostics[0]["messageText"].as_str().unwrap();
    let package = sdk.package.canonicalize().unwrap();
    let expected = vize_shared_lib::cstr!(
        "Cannot resolve vue from the installed Vize SDK at {}. Install vue alongside vize, or install vize in the project being checked. The Vize SDK declarations cannot be loaded safely from this installation.",
        package.display()
    );
    assert_eq!(message, expected.as_str());

    std::fs::rename(&project_vue, &shared_vue).unwrap();
    assert!(sdk.open_result().get("optionDiagnostics").is_none());
    sdk.assert_projection(Mode::Shared);
}
