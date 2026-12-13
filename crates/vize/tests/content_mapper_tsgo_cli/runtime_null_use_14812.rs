//! #14812: runtime null props match Vue through the actual mapper and CLI.

use std::{fs, path::PathBuf, process::Command};

use serde::Deserialize;
use serde_json::json;

use super::{
    TSGO_ENV, check_project, install_mapper_manifest, install_vue_package, output_text,
    workspace_root,
};

const CONFIG: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/typechecker/runtime-null-prop-14812/tsconfig.json.txt"
));
const CASES: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/typechecker/runtime-null-prop-14812/cases.json"
));
const ORIGINAL: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/typechecker/runtime-null-prop-14812/Child.vue.txt"
));

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Case {
    id: String,
    source: String,
    mapper_exit: i32,
    mapper_stdout: String,
    cli_diagnostics: Vec<String>,
}

#[test]
fn runtime_null_prop_uses_match_vue_with_typed_errors_and_repairs() {
    let Some(tsgo) = std::env::var_os(TSGO_ENV).map(PathBuf::from) else {
        eprintln!("skipping exact Content Mapper conformance: {TSGO_ENV} is not set");
        return;
    };
    assert!(tsgo.is_file(), "{TSGO_ENV} is not a file");
    let cases_root = workspace_root().join("target/vize-tests/tests");
    fs::create_dir_all(&cases_root).unwrap();
    let project = tempfile::Builder::new()
        .prefix("runtime-null-prop-14812-")
        .tempdir_in(cases_root)
        .unwrap();
    install_mapper_manifest(project.path());
    install_vue_package(project.path());
    fs::create_dir(project.path().join("src")).unwrap();
    fs::write(project.path().join("tsconfig.json"), CONFIG).unwrap();
    let cases: Vec<Case> = serde_json::from_str(CASES).unwrap();
    assert_eq!(cases.len(), 10);
    assert_eq!(cases[0].source, ORIGINAL);
    for case in cases {
        let expected_exit = if case.cli_diagnostics.is_empty() {
            0
        } else {
            2
        };
        assert_eq!(case.mapper_exit, expected_exit, "{}", case.id);
        fs::write(project.path().join("src/Child.vue"), &case.source).unwrap();
        let mapper = check_project(&tsgo, project.path(), "tsconfig.json");
        println!(
            "runtime-null-use-14812-observation {}",
            json!({"case":case.id,"host":"mapper","native":tsgo,"cwd":project.path(),
                "source":case.source,"config":CONFIG,"status":mapper.status.code(),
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
                "tsconfig.json",
                "src",
            ])
            .output()
            .unwrap();
        println!(
            "runtime-null-use-14812-observation {}",
            json!({"case":case.id,"host":"cli","native":tsgo,"cwd":project.path(),
                "source":case.source,"config":CONFIG,"status":cli.status.code(),
                "stdout":cli.stdout,"stderr":cli.stderr})
        );
        assert_eq!(
            cli.status.code(),
            Some(i32::from(case.mapper_exit != 0)),
            "{}",
            output_text(&cli)
        );
        assert_eq!(cli.stderr, b"", "{}", output_text(&cli));
        let config: serde_json::Value = serde_json::from_str(CONFIG).unwrap();
        assert_eq!(
            serde_json::from_slice::<serde_json::Value>(&cli.stdout).unwrap(),
            json!({"files":[{"file":"src/Child.vue","diagnostics":case.cli_diagnostics}],
                "programs":[{"root":".","tsconfig":"tsconfig.json",
                    "compilerOptions":config["compilerOptions"],"files":["src/Child.vue"]}],
                "errorCount":case.cli_diagnostics.len(),"warningCount":0,"fileCount":1}),
            "{}",
            output_text(&cli)
        );
    }
    fs::write(project.path().join("src/Child.vue"), ORIGINAL).unwrap();
    assert_eq!(
        fs::read_to_string(project.path().join("src/Child.vue")).unwrap(),
        ORIGINAL
    );
    println!("runtime-null-use-14812-actual-packets 20");
}
