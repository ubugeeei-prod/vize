//! Application modules and the source dependencies needed only by owned examples.

use std::fs;

use serde_json::{Value, json};

use super::super::fs_ops::sha256_hex;
use super::fixture::{Item, Project, write_registry_as};
use super::lockfile;

fn module_registry(project: &Project) -> Value {
    let directory = project.registry("routing");
    write_registry_as(
        &directory,
        "@vizejs/lib-routing",
        "module",
        "1.0.0",
        &[
            Item::new("main", &[("main.ts", "export const main = 1;\n")], &[]),
            Item::new(
                "helper",
                &[("helper.ts", "export { base as helper } from './base.ts';\n")],
                &["base"],
            ),
            Item::new("base", &[("base.ts", "export const base = 2;\n")], &[]),
        ],
    );
    let path = directory.join("registry.json");
    let mut manifest: Value = serde_json::from_slice(&fs::read(path).unwrap()).unwrap();
    manifest["schemaVersion"] = json!(2);
    manifest["defaultTargetDirectory"] = json!("src/router");
    manifest["defaultItem"] = json!("main");
    let example = "import { helper } from './helper.ts';\nexport const example = helper;\n";
    fs::write(directory.join("files/main-example.ts"), example).unwrap();
    let main = manifest["items"]
        .as_array_mut()
        .unwrap()
        .iter_mut()
        .find(|item| item["name"] == "main")
        .unwrap();
    main["examples"] = json!([{
        "path": "main-example.ts", "title": "Owned module example", "description": "Exercise a separate source unit.",
        "sha256": sha256_hex(example.as_bytes()).as_str(), "size": example.len(),
    }]);
    main["exampleDependencies"] = json!(["base", "helper"]);
    manifest
}

fn write(project: &Project, manifest: &Value) {
    fs::write(
        project.registry("routing").join("registry.json"),
        serde_json::to_vec_pretty(manifest).unwrap(),
    )
    .unwrap();
}

#[test]
fn modules_install_only_runtime_sources_unless_the_example_is_requested() {
    let project = Project::new();
    write(&project, &module_registry(&project));
    project
        .run_with(&["routing"], &["pull", "routing"])
        .unwrap();
    assert_eq!(
        project.read("src/router/main.ts"),
        "export const main = 1;\n"
    );
    assert_eq!(lockfile(&project).items.len(), 1);
    assert!(!project.path("src/router/helper.ts").exists());
    let dry = project.json(
        &["routing"],
        &["pull", "routing/main", "--with-examples", "--dry-run"],
    );
    assert_eq!(dry["items"].as_array().unwrap().len(), 3);
    assert!(!project.path("src/router/main-example.ts").exists());
    project
        .run_with(&["routing"], &["pull", "routing/main", "--with-examples"])
        .unwrap();
    let lock = lockfile(&project);
    assert_eq!(lock.items.len(), 3);
    assert!(lock.get("routing", "main").unwrap().examples);
    assert_eq!(
        lock.get("routing", "main").unwrap().registry_dependencies,
        ["base", "helper"]
    );
    assert!(!lock.get("routing", "helper").unwrap().examples);
    assert!(!lock.get("routing", "helper").unwrap().direct);
    assert!(project.path("src/router/main-example.ts").is_file());
    assert!(
        project
            .run_with(&["routing"], &["remove", "routing/helper"])
            .is_err()
    );
    project
        .run_with(&["routing"], &["remove", "routing/main"])
        .unwrap();
    assert!(!project.path("src/router/main.ts").exists());
    assert!(!project.path("src/router/helper.ts").exists());
    assert!(!project.path("vize-lib.lock.json").exists());
}

#[test]
fn module_and_example_features_require_version_two_and_complete_owned_dependencies() {
    for mutation in [
        "version",
        "unknown",
        "incomplete",
        "no-example",
        "default",
        "duplicate",
    ] {
        let project = Project::new();
        let mut manifest = module_registry(&project);
        match mutation {
            "version" => manifest["schemaVersion"] = json!(1),
            "unknown" => manifest["items"][0]["exampleDependencies"] = json!(["missing"]),
            "incomplete" => manifest["items"][0]["exampleDependencies"] = json!(["helper"]),
            "default" => manifest["defaultItem"] = json!("missing"),
            "duplicate" => {
                manifest["items"][0]["exampleDependencies"] = json!(["base", "helper", "helper"])
            }
            _ => manifest["items"][0]["examples"] = json!([]),
        }
        write(&project, &manifest);
        assert!(
            project
                .run_with(&["routing"], &["pull", "routing/main", "--with-examples"])
                .is_err(),
            "{mutation}"
        );
        assert!(!project.path("src").exists());
        assert!(!project.path("vize-lib.lock.json").exists());
    }
}

#[test]
fn dependency_only_example_changes_are_visible_and_update_without_another_flag() {
    let project = Project::new();
    let mut manifest = module_registry(&project);
    manifest["items"][0]["exampleDependencies"] = json!([]);
    write(&project, &manifest);
    project
        .run_with(&["routing"], &["pull", "routing/main", "--with-examples"])
        .unwrap();
    manifest["items"][0]["exampleDependencies"] = json!(["base", "helper"]);
    write(&project, &manifest);
    let status = project.json(&["routing"], &["--offline", "status"]);
    assert_eq!(status["items"][0]["upstream"], "update-available");
    project
        .run_with(&["routing"], &["update", "routing/main"])
        .unwrap();
    assert!(project.path("src/router/helper.ts").is_file());
    let fresh = project.json(&["routing"], &["--offline", "status"]);
    assert!(
        fresh["items"]
            .as_array()
            .unwrap()
            .iter()
            .all(|item| item["upstream"] == "up-to-date")
    );
}
