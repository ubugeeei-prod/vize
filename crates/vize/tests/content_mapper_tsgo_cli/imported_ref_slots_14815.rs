//! #14815: imported Ref slot payloads preserve their module identity and typed errors.

use std::{fs, path::PathBuf, process::Command};

use serde::Deserialize;
use serde_json::json;

use super::{
    TSGO_ENV, check_project, install_mapper_manifest, install_vue_package, output_text,
    workspace_root,
};

const CONFIG: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/typechecker/imported-ref-slots-14815/tsconfig.mapper.json.txt"
));
const CASES: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/typechecker/imported-ref-slots-14815/cases.json"
));
const ORIGINAL: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/typechecker/imported-ref-slots-14815/App.vue.txt"
));

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Case {
    id: String,
    app: String,
    types: String,
    mapper_exit: i32,
    mapper_stdout: String,
    cli_diagnostics: Vec<String>,
}

#[test]
fn imported_ref_slots_keep_typed_payloads_and_conservative_name_checks() {
    let Some(tsgo) = std::env::var_os(TSGO_ENV).map(PathBuf::from) else {
        eprintln!("skipping exact Content Mapper conformance: {TSGO_ENV} is not set");
        return;
    };
    assert!(tsgo.is_file(), "{TSGO_ENV} is not a file");
    let cases_root = workspace_root().join("target/vize-tests/tests");
    fs::create_dir_all(&cases_root).unwrap();
    let project = tempfile::Builder::new()
        .prefix("imported-ref-slots-14815-")
        .tempdir_in(cases_root)
        .unwrap();
    install_mapper_manifest(project.path());
    install_vue_package(project.path());
    for name in ["List.vue", "types.ts"] {
        fs::copy(
            workspace_root()
                .join("tests/_fixtures/differential/typechecker/imported-ref-slots-14815")
                .join(format!("{name}.txt")),
            project.path().join(name),
        )
        .unwrap();
    }
    fs::write(project.path().join("tsconfig.mapper.json"), CONFIG).unwrap();
    let cases: Vec<Case> = serde_json::from_str(CASES).unwrap();
    assert_eq!(cases.len(), 11);
    assert_eq!(cases[0].app, ORIGINAL);
    for case in cases {
        let expected_exit = if case.cli_diagnostics.is_empty() {
            0
        } else {
            2
        };
        assert_eq!(case.mapper_exit, expected_exit, "{}", case.id);
        fs::write(project.path().join("App.vue"), &case.app).unwrap();
        fs::write(project.path().join("types.ts"), &case.types).unwrap();
        let mapper = check_project(&tsgo, project.path(), "tsconfig.mapper.json");
        println!(
            "imported-ref-slots-14815-observation {}",
            json!({"case":case.id,"host":"mapper","native":tsgo,"cwd":project.path(),
                "app":case.app,"types":case.types,"config":CONFIG,"status":mapper.status.code(),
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
                ".",
            ])
            .output()
            .unwrap();
        println!(
            "imported-ref-slots-14815-observation {}",
            json!({"case":case.id,"host":"cli","native":tsgo,"cwd":project.path(),
                "app":case.app,"types":case.types,"config":CONFIG,"status":cli.status.code(),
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
            json!({"files":[{"file":"App.vue","diagnostics":case.cli_diagnostics},{"file":"List.vue","diagnostics":[]},{"file":"types.ts","diagnostics":[]}],
                "programs":[{"root":".","tsconfig":"tsconfig.mapper.json",
                    "compilerOptions":config["compilerOptions"],"files":["App.vue","List.vue","types.ts"]}],
                "errorCount":case.cli_diagnostics.len(),"warningCount":0,"fileCount":3}),
            "{}",
            output_text(&cli)
        );
    }
    fs::write(project.path().join("App.vue"), ORIGINAL).unwrap();
    assert_eq!(
        fs::read_to_string(project.path().join("App.vue")).unwrap(),
        ORIGINAL
    );
    println!("imported-ref-slots-14815-actual-packets 22");
}
