//! Nuxt auto-imported types from declaration, format-specific and TSX modules.
//!
//! Without generated types, `vize check` re-exports each type the project's
//! `types` directory exports, from the module that declares it: `user.d.ts`
//! by its extensionless path, `fmt.mts` and `shape.d.mts` by their `.mjs`
//! spelling, and `model.ts` and `model.tsx`, which share a stem, each by its
//! own path. Every type must resolve, and must be the one a direct import of
//! its module loads: a class with a private member from one module instance
//! is not assignable to the same class from another.
use super::{
    Command, Path, corsa_requirement, link_workspace_vue, resolve_test_corsa_path, unique_case_dir,
    workspace_root,
};

const FIXTURE: &str = "tests/_fixtures/differential/typechecker/nuxt-type-reexport-module-identity";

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
    (output.status.code(), diagnostics)
}

#[test]
fn auto_imported_types_load_the_module_a_direct_import_loads() {
    let Some(runtime) = corsa_requirement::required_or_skip(resolve_test_corsa_path()) else {
        return;
    };
    let fixture = workspace_root().join(FIXTURE);
    let project = unique_case_dir("nuxt-type-reexport-module-identity");
    let _ = std::fs::remove_dir_all(&project);
    std::fs::create_dir_all(project.join("app/types")).unwrap();
    link_workspace_vue(&project).unwrap();
    for (input, output) in [
        ("tsconfig.json.txt", "tsconfig.json"),
        ("nuxt.config.ts.txt", "nuxt.config.ts"),
        ("Reported.vue.txt", "app/Reported.vue"),
        ("Identity.vue.txt", "app/Identity.vue"),
        ("user.d.ts.txt", "app/types/user.d.ts"),
        ("model.ts.txt", "app/types/model.ts"),
        ("model.tsx.txt", "app/types/model.tsx"),
        ("widget.tsx.txt", "app/types/widget.tsx"),
        ("fmt.mts.txt", "app/types/fmt.mts"),
        ("legacy.cts.txt", "app/types/legacy.cts"),
        ("shape.d.mts.txt", "app/types/shape.d.mts"),
        ("decl.d.cts.txt", "app/types/decl.d.cts"),
    ] {
        std::fs::copy(fixture.join(input), project.join(output)).unwrap();
    }

    // tsc 5.9 and tsgo report exactly these rows when the same re-exports are
    // declared globally, as Nuxt's generated import manifest declares them.
    assert_eq!(
        run(&project, &runtime),
        (
            Some(1),
            [
                "Reported.vue error:2:22 [TS2322] Type 'string' is not assignable to type 'number'.",
                "Reported.vue error:3:7 [TS2322] Type 'number' is not assignable to type 'string'.",
                "Reported.vue error:4:7 [TS2322] Type 'string' is not assignable to type 'number'.",
                "Reported.vue error:5:7 [TS2322] Type 'number' is not assignable to type 'boolean'.",
                "Reported.vue error:6:7 [TS2322] Type 'number' is not assignable to type 'boolean'.",
                "Reported.vue error:7:7 [TS2322] Type 'number' is not assignable to type 'bigint'.",
                "Reported.vue error:8:24 [TS2322] Type '2' is not assignable to type '1'.",
                "Reported.vue error:9:22 [TS2322] Type '2' is not assignable to type '1'.",
            ]
            .map(str::to_owned)
            .to_vec()
        )
    );
    std::fs::remove_dir_all(project).unwrap();
}
