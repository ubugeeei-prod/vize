//! Generated type membership, with the whole reported SFC and independent controls.
use super::{
    Command, Path, corsa_requirement, link_workspace_vue, resolve_test_corsa_path, unique_case_dir,
    workspace_root,
};

const FIXTURE: &str = "tests/_fixtures/differential/typechecker/nuxt-unexported-types-14625";

fn run(project: &Path, runtime: &Path) -> (Option<i32>, Vec<String>) {
    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(project)
        .env("CORSA_PATH", runtime)
        .args(["check", "--format", "json"])
        .output()
        .unwrap();
    let report: serde_json::Value = serde_json::from_slice(&output.stdout)
        .unwrap_or_else(|error| panic!("{error}\n{}", String::from_utf8_lossy(&output.stderr)));
    let diagnostics = report["files"]
        .as_array()
        .unwrap()
        .iter()
        .flat_map(|file| {
            let name = file["file"].as_str().unwrap().replace('\\', "/");
            file["diagnostics"]
                .as_array()
                .unwrap()
                .iter()
                .map(move |diagnostic| {
                    let text = diagnostic.as_str().unwrap();
                    format!(
                        "{} {}",
                        name.rsplit('/').next().unwrap(),
                        text.split(" (source:").next().unwrap()
                    )
                })
        })
        .collect::<Vec<_>>();
    assert_eq!(report["errorCount"], diagnostics.len());
    assert_eq!(report["warningCount"], 0);
    (output.status.code(), diagnostics)
}

#[test]
fn generated_imports_own_global_type_membership() {
    let Some(runtime) = corsa_requirement::required_or_skip(resolve_test_corsa_path()) else {
        return;
    };
    let fixture = workspace_root().join(FIXTURE);
    let missing = "app.vue error:3:17 [TS2304] Cannot find name 'Composer'.";
    let calibration =
        "app.vue error:4:7 [TS2322] Type 'string' is not assignable to type 'number'.";
    for (name, manifest, source, expected) in [
        (
            "missing",
            Some("imports-empty.d.ts.txt"),
            "Reported.vue.txt",
            vec![missing, calibration],
        ),
        (
            "repaired",
            Some("imports-empty.d.ts.txt"),
            "Clean.vue.txt",
            vec![],
        ),
        (
            "declared",
            Some("imports-declared.d.ts.txt"),
            "Declared.vue.txt",
            vec![],
        ),
        ("fallback", None, "Reported.vue.txt", vec![calibration]),
    ] {
        let project = unique_case_dir(&format!("nuxt-global-types-14625-{name}"));
        std::fs::create_dir_all(project.join("app")).unwrap();
        std::fs::create_dir_all(project.join(".nuxt/types")).unwrap();
        link_workspace_vue(&project).unwrap();
        let references = if manifest.is_some() {
            "nuxt.d.ts.txt"
        } else {
            "nuxt-components-only.d.ts.txt"
        };
        for (input, output) in [
            ("tsconfig.json.txt", "tsconfig.json"),
            ("nuxt.config.ts.txt", "nuxt.config.ts"),
            (references, ".nuxt/nuxt.d.ts"),
            ("components.d.ts.txt", ".nuxt/types/components.d.ts"),
            ("payload-types.ts.txt", "app/types.ts"),
            (source, "app/app.vue"),
        ] {
            std::fs::copy(fixture.join(input), project.join(output)).unwrap();
        }
        if let Some(manifest) = manifest {
            std::fs::copy(
                fixture.join(manifest),
                project.join(".nuxt/types/imports.d.ts"),
            )
            .unwrap();
        }
        let observed = run(&project, &runtime);
        assert_eq!(
            observed,
            (
                Some(if expected.is_empty() { 0 } else { 1 }),
                expected.into_iter().map(String::from).collect::<Vec<_>>()
            ),
            "{name}"
        );
        std::fs::remove_dir_all(project).unwrap();
    }
}
