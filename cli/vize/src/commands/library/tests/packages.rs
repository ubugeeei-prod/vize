//! Modular package discovery and source-owned install/update/remove lifecycle.
use serde_json::Value;

use super::fixture::{Item, Project, write_registry_as};
use super::lockfile;

fn registry(project: &Project, package: &str, version: &str, body: &str) {
    let directory = project.registry(package);
    write_registry_as(
        &directory,
        &vize_shared_lib::cstr!("@vizejs/lib-{package}"),
        "composable",
        version,
        &[Item::new(
            "use-event-listener",
            &[("use-event-listener.ts", body)],
            &[],
        )],
    );
    let path = directory.join("registry.json");
    let mut manifest: Value = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
    manifest["defaultTargetDirectory"] = Value::from(format!("src/composables/{package}"));
    std::fs::write(path, serde_json::to_vec(&manifest).unwrap()).unwrap();
}

#[test]
fn packages_of_the_same_kind_are_resolved_by_identity_and_keep_separate_targets() {
    let project = Project::new();
    registry(
        &project,
        "events",
        "1.0.0",
        "export const source = 'events';\n",
    );
    registry(
        &project,
        "focus",
        "1.0.0",
        "export const source = 'focus';\n",
    );
    let listed = project.json(&["events", "focus"], &["list"]);
    assert_eq!(listed["items"][0]["source"], "events");
    assert_eq!(listed["items"][1]["source"], "focus");
    project
        .run_with(
            &["events", "focus"],
            &[
                "pull",
                "events/use-event-listener",
                "focus/use-event-listener",
            ],
        )
        .unwrap();
    assert_eq!(
        project.read("src/composables/events/use-event-listener.ts"),
        "export const source = 'events';\n"
    );
    assert_eq!(
        project.read("src/composables/focus/use-event-listener.ts"),
        "export const source = 'focus';\n"
    );
    let lock = lockfile(&project);
    assert_eq!(lock.items.len(), 2);
    assert_eq!(
        lock.get("events", "use-event-listener").unwrap().label(),
        "events/use-event-listener"
    );
    assert_eq!(lock.find("events/use-event-listener").len(), 1);
    let error = project
        .run_with(&["events", "focus"], &["info", "use-event-listener"])
        .unwrap_err();
    assert_eq!(
        error.message(),
        "\"use-event-listener\" is ambiguous; use one of events/use-event-listener, focus/use-event-listener"
    );
}

#[test]
fn modular_updates_preserve_edits_and_removal_uses_the_same_source_name() {
    let project = Project::new();
    let original = "export const value = 1;\n";
    registry(&project, "events", "1.0.0", original);
    project
        .run_with(&["events"], &["pull", "events/use-event-listener"])
        .unwrap();
    let file = "src/composables/events/use-event-listener.ts";
    project.write(file, "export const value = 2;\n");
    registry(&project, "events", "1.0.1", original);
    project
        .run_with(&["events"], &["update", "events/use-event-listener"])
        .unwrap();
    assert_eq!(project.read(file), "export const value = 2;\n");
    registry(&project, "events", "1.0.2", "export const value = 3;\n");
    assert!(
        project
            .run_with(&["events"], &["update", "events/use-event-listener"])
            .is_err()
    );
    assert_eq!(project.read(file), "export const value = 2;\n");
    assert_eq!(
        lockfile(&project)
            .get("events", "use-event-listener")
            .unwrap()
            .version,
        "1.0.1"
    );
    project.write(file, original);
    project
        .run_with(&["events"], &["remove", "events/use-event-listener"])
        .unwrap();
    assert!(!project.path(file).exists());
    assert!(!project.path("vize-lib.lock.json").exists());
}

#[test]
fn explicit_package_resolution_never_uses_another_packages_same_named_item() {
    let project = Project::new();
    registry(&project, "focus", "1.0.0", "export {};\n");
    let error = project
        .run_with(
            &["focus"],
            &["--offline", "pull", "events/use-event-listener"],
        )
        .unwrap_err();
    assert_eq!(error.message(), "no --registry provides events items");
    assert!(!project.path("vize-lib.lock.json").exists());
}

#[test]
fn ambiguity_candidates_always_select_one_package() {
    let project = Project::new();
    for package in ["button", "focus"] {
        write_registry_as(
            &project.registry(package),
            &vize_shared_lib::cstr!("@vizejs/lib-{package}"),
            "ui",
            "1.0.0",
            &[Item::new(
                "button",
                &[("button.vue", "<template><button /></template>")],
                &[],
            )],
        );
    }
    let error = project
        .run_with(&["button", "focus"], &["info", "button"])
        .unwrap_err();
    assert_eq!(
        error.message(),
        "\"button\" is ambiguous; use one of button/button, focus/button"
    );
    for package in ["button", "focus"] {
        let qualified = format!("{package}/button");
        let info = project.json(&["button", "focus"], &["info", &qualified]);
        assert_eq!(info["source"], package);
    }
}

#[cfg(unix)]
#[test]
fn a_missing_feature_falls_back_to_legacy_and_configured_npm_sources() {
    use std::os::unix::fs::PermissionsExt;
    for kind in ["feature", "legacy", "namespace"] {
        let namespace = kind == "namespace";
        let project = Project::new();
        let package = match kind {
            "feature" => "@vizejs/lib-locale",
            "namespace" => "@acme/ui",
            _ => "@vizejs/ui",
        };
        write_registry_as(
            &project.registry("packed/package/registry"),
            package,
            "ui",
            "1.0.0",
            &[Item::new(
                "locale",
                &[("locale.ts", "export const locale = 'en';")],
                &[],
            )],
        );
        if namespace {
            project.write(
                "vite.config.mjs",
                r#"export default { vue: { lib: { registries: { "@acme": "npm:@acme/ui" } } } };"#,
            );
        }
        let log = project.registry("npm.log");
        let npm = project.registry("npm.sh");
        std::fs::write(
            &npm,
            vize_shared_lib::cstr!(
                include_str!("../../../../tests/programs/pack-fallback-registry.sh.in"),
                log.display(),
                format!("{package}@latest"),
                project.registry("packed").display(),
            )
            .as_str(),
        )
        .unwrap();
        std::fs::set_permissions(&npm, std::fs::Permissions::from_mode(0o755)).unwrap();
        let info = project.json(&[], &["--npm", npm.to_str().unwrap(), "info", "locale"]);
        assert_eq!(info["package"], package);
        let calls = std::fs::read_to_string(log).unwrap();
        let expected = if namespace {
            vec![
                "@vizejs/lib-locale@latest",
                "@vizejs/ui@latest",
                "@vizejs/composable@latest",
                "@acme/ui@latest",
            ]
        } else if kind == "feature" {
            vec!["@vizejs/lib-locale@latest"]
        } else {
            vec![
                "@vizejs/lib-locale@latest",
                "@vizejs/ui@latest",
                "@vizejs/composable@latest",
            ]
        };
        assert_eq!(calls.lines().collect::<Vec<_>>(), expected);
    }
}
