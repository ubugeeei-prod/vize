//! Relative interface payloads keep identity across sibling mapped slots (#14835).

use std::{collections::BTreeMap, fs, path::PathBuf, process::Command};

use serde::Deserialize;
use serde_json::json;

use super::{
    TSGO_ENV, check_project, install_mapper_manifest, install_vue_package, output_text,
    workspace_root,
};

const FIXTURE: &str = "tests/_fixtures/differential/typechecker/relative-sibling-slot-14835";
const CASES: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/typechecker/relative-sibling-slot-14835/cases.json"
));
const CONFIG: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/typechecker/relative-sibling-slot-14835/tsconfig.mapper.json.txt"
));

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Case {
    id: String,
    files: BTreeMap<String, String>,
    mapper_exit: i32,
    mapper_stdout: String,
    cli_exit: i32,
    cli_json: serde_json::Value,
}

#[test]
fn relative_sibling_interfaces_keep_mapped_payloads_and_file_identity() {
    let Some(tsgo) = std::env::var_os(TSGO_ENV).map(PathBuf::from) else {
        eprintln!("skipping exact Content Mapper conformance: {TSGO_ENV} is not set");
        return;
    };
    assert!(tsgo.is_file(), "{TSGO_ENV} is not a file");
    let cases: Vec<Case> = serde_json::from_str(CASES).unwrap();
    assert_eq!(cases.len(), 10);
    for name in ["App.vue", "List.vue", "group.ts", "types.ts"] {
        assert_eq!(
            cases[0].files[name],
            fs::read_to_string(workspace_root().join(FIXTURE).join(format!("{name}.txt"))).unwrap()
        );
    }
    let cases_root = workspace_root().join("target/vize-tests/tests");
    fs::create_dir_all(&cases_root).unwrap();
    for case in cases {
        let project = tempfile::Builder::new()
            .prefix("relative-sibling-slots-14835-")
            .tempdir_in(&cases_root)
            .unwrap();
        install_mapper_manifest(project.path());
        install_vue_package(project.path());
        fs::write(project.path().join("tsconfig.mapper.json"), CONFIG).unwrap();
        for (name, source) in &case.files {
            let target = project.path().join(name);
            fs::create_dir_all(target.parent().unwrap()).unwrap();
            fs::write(target, source).unwrap();
        }
        let mapper = check_project(&tsgo, project.path(), "tsconfig.mapper.json");
        println!(
            "relative-sibling-slots-14835-observation {}",
            json!({"case":case.id,"host":"mapper","native":tsgo,"cwd":project.path(),
                "files":case.files,"config":CONFIG,"status":mapper.status.code(),
                "stdout":mapper.stdout,"stderr":mapper.stderr})
        );
        assert_eq!(
            mapper.status.code(),
            Some(case.mapper_exit),
            "{}",
            output_text(&mapper)
        );
        assert_eq!(
            mapper.stdout,
            case.mapper_stdout.as_bytes(),
            "{}",
            output_text(&mapper)
        );
        assert_eq!(mapper.stderr, b"", "{}", output_text(&mapper));
        let cli = Command::new(env!("CARGO_BIN_EXE_vize"))
            .current_dir(project.path())
            .env("CORSA_PATH", &tsgo)
            .args([
                "check",
                "--quiet",
                "--format",
                "json",
                "--tsconfig",
                "tsconfig.mapper.json",
            ])
            .output()
            .unwrap();
        println!(
            "relative-sibling-slots-14835-observation {}",
            json!({"case":case.id,"host":"cli","native":tsgo,"cwd":project.path(),
                "files":case.files,"config":CONFIG,"status":cli.status.code(),
                "stdout":cli.stdout,"stderr":cli.stderr})
        );
        assert_eq!(
            cli.status.code(),
            Some(case.cli_exit),
            "{}",
            output_text(&cli)
        );
        assert_eq!(cli.stderr, b"", "{}", output_text(&cli));
        assert_eq!(
            serde_json::from_slice::<serde_json::Value>(&cli.stdout).unwrap(),
            case.cli_json,
            "{}",
            output_text(&cli)
        );
        for (name, source) in &case.files {
            assert_eq!(
                fs::read_to_string(project.path().join(name)).unwrap(),
                *source
            );
        }
    }
    println!("relative-sibling-slots-14835-actual-packets 20");
}
