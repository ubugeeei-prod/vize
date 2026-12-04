//! Modular package discovery and source-owned install/update/remove lifecycle.
use serde_json::Value;

use super::fixture::{Item, Project, write_registry_as};
use super::lockfile;

fn registry(project: &Project, package: &str, version: &str, body: &str) {
    let directory = project.registry(package);
    write_registry_as(
        &directory,
        &vize_l0::cstr!("@vizejs/lib-{package}"),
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
