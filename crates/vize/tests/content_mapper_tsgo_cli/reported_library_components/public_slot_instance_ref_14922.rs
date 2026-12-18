use std::{fs, path::PathBuf};

use serde_json::json;

use super::super::{
    TSGO_ENV, check_project, install_mapper_manifest, install_vue_package, output_text,
    workspace_root,
};

#[test]
fn typed_slot_component_ref_is_accepted_as_a_vue_public_instance() {
    let Some(tsgo) = std::env::var_os(TSGO_ENV).map(PathBuf::from) else {
        eprintln!("skipping Content Mapper conformance: {TSGO_ENV} is not set");
        return;
    };
    let project = tempfile::tempdir().unwrap();
    let project = project.path();
    install_mapper_manifest(project);
    install_vue_package(project);
    let fixture = workspace_root()
        .join("tests/_fixtures/differential/typechecker/public-slot-instance-ref-14922");
    for file in ["App.vue", "ButtonBase.vue"] {
        fs::copy(fixture.join(format!("{file}.txt")), project.join(file)).unwrap();
    }
    fs::write(
        project.join("tsconfig.json"),
        serde_json::to_vec(&json!({
            "compilerOptions": {
                "strict": true, "noEmit": true, "skipLibCheck": true,
                "target": "ES2022", "module": "ESNext", "moduleResolution": "bundler",
                "types": [], "lib": ["ES2022", "DOM"]
            },
            "contentMappers": [{ "package": "vize", "extensions": [".vue"] }],
            "include": ["App.vue"]
        }))
        .unwrap(),
    )
    .unwrap();
    let output = check_project(&tsgo, project, "tsconfig.json");
    assert!(!output.status.success(), "{}", output_text(&output));
    assert_eq!(
        std::str::from_utf8(&output.stdout)
            .unwrap()
            .lines()
            .collect::<Vec<_>>(),
        [
            "App.vue(9,34): error TS2322: Type 'string' is not assignable to type 'number'.",
            "App.vue(11,8): error TS2345: Argument of type 'boolean' is not assignable to parameter of type 'Readonly<ShallowRef<ComponentPublicInstance | null>>'.",
        ],
        "{}",
        output_text(&output)
    );
}
