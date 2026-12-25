//! Pin standard-tsgo acceptance for unresolved framework global components (#10185).

use std::path::PathBuf;

use serde::Deserialize;

use super::{
    TSGO_ENV, check_project, install_mapper_manifest, install_vue_package, output_text,
    workspace_root,
};

const GENERIC_LIBRARY_FIXTURE: &str = "global-generic-library-slots-12971";

const CASES: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/typechecker/content-mapper-global-component-10185/cases.json"
));

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Fixture {
    historical_issue: u32,
    cases: Vec<Case>,
}

#[derive(Deserialize)]
struct Case {
    id: String,
    inputs: Vec<Input>,
    diagnostics: Vec<String>,
}

#[derive(Deserialize)]
struct Input {
    file: String,
    source: String,
}

fn fixture_root() -> PathBuf {
    workspace_root()
        .join("tests/_fixtures/differential/typechecker/content-mapper-global-component-10185")
}

#[test]
fn standard_tsgo_accepts_unimported_framework_global_components() {
    let Some(tsgo) = std::env::var_os(TSGO_ENV).map(PathBuf::from) else {
        eprintln!("skipping exact Content Mapper conformance: {TSGO_ENV} is not set");
        return;
    };
    assert!(tsgo.is_file(), "{TSGO_ENV} is not a file");

    let fixture: Fixture = serde_json::from_str(CASES).unwrap();
    assert_eq!(fixture.historical_issue, 10185);
    assert_eq!(fixture.cases.len(), 1, "retain the complete reported shape");
    for case in fixture.cases {
        assert!(
            case.diagnostics.is_empty(),
            "the reported project is accepted"
        );
        let cases_root = workspace_root().join("target/vize-tests/tests");
        std::fs::create_dir_all(&cases_root).unwrap();
        let project = tempfile::Builder::new()
            .prefix("content-mapper-global-component-")
            .tempdir_in(cases_root)
            .unwrap();
        install_mapper_manifest(project.path());
        install_vue_package(project.path());
        for input in case.inputs {
            let target = project.path().join(input.file);
            std::fs::create_dir_all(target.parent().unwrap()).unwrap();
            std::fs::copy(fixture_root().join(input.source), target).unwrap();
        }

        let output = check_project(&tsgo, project.path(), "tsconfig.json");
        if !output.status.success() {
            let source = std::fs::read_to_string(project.path().join("src/App.vue")).unwrap();
            let transform = vize_content_mapper_typechecker::generate_vue_content_mapper_transform(
                &project.path().join("src/App.vue"),
                &source,
            )
            .unwrap();
            panic!(
                "{}: {}\nvirtual TypeScript:\n{}",
                case.id,
                output_text(&output),
                transform.text
            );
        }
        assert_eq!(output.stdout, b"", "{}: {}", case.id, output_text(&output));
        assert_eq!(output.stderr, b"", "{}: {}", case.id, output_text(&output));
    }
}

#[test]
fn globally_registered_generic_library_component_preserves_slot_inference() {
    let Some(tsgo) = std::env::var_os(TSGO_ENV).map(PathBuf::from) else {
        eprintln!("skipping generic global component conformance: {TSGO_ENV} is not set");
        return;
    };
    assert!(tsgo.is_file(), "{TSGO_ENV} is not a file");

    let fixture = workspace_root()
        .join("tests/_fixtures/differential/typechecker")
        .join(GENERIC_LIBRARY_FIXTURE);
    let cases_root = workspace_root().join("target/vize-tests/tests");
    std::fs::create_dir_all(&cases_root).unwrap();
    let project = tempfile::Builder::new()
        .prefix("content-mapper-global-generic-library-")
        .tempdir_in(cases_root)
        .unwrap();
    install_mapper_manifest(project.path());
    install_vue_package(project.path());
    for name in [
        "tsconfig.json",
        "src/components.d.ts",
        "src/global.vue",
        "src/imported.vue",
        "src/lib/data-list.js",
        "src/lib/data-list.d.ts",
    ] {
        let source = fixture.join(format!("{name}.txt"));
        let target = project.path().join(name);
        std::fs::create_dir_all(target.parent().unwrap()).unwrap();
        std::fs::copy(source, target).unwrap();
    }

    let output = check_project(&tsgo, project.path(), "tsconfig.json");
    assert!(output.status.success(), "{}", output_text(&output));
    assert_eq!(output.stdout, b"", "{}", output_text(&output));
    assert_eq!(output.stderr, b"", "{}", output_text(&output));

    for name in ["src/global.vue", "src/imported.vue"] {
        let path = project.path().join(name);
        let source = std::fs::read_to_string(&path).unwrap();
        let probe = source.replace("item.name", "item.__vizeMissingSlotProperty");
        assert_ne!(probe, source);
        std::fs::write(path, probe).unwrap();
    }
    let output = check_project(&tsgo, project.path(), "tsconfig.json");
    assert_eq!(output.status.code(), Some(2), "{}", output_text(&output));
    assert_eq!(output.stderr, b"", "{}", output_text(&output));
    let stdout = String::from_utf8_lossy(&output.stdout);
    assert_eq!(stdout.matches("error TS2339").count(), 2, "{stdout}");
    assert_eq!(
        stdout.matches("__vizeMissingSlotProperty").count(),
        2,
        "{stdout}"
    );
}
