//! Nuxt component declarations that live in a pnpm store entry.
//!
//! With pnpm, `node_modules/<pkg>` links into `node_modules/.pnpm`, and Nuxt's
//! generated `components.d.ts` names components by their store path. A Nuxt
//! component shipped as a `.vue` file (`<NuxtTime>`, `<NuxtErrorBoundary>`,
//! `<NuxtWelcome>`) is typed by the `.vue.d.ts` beside it. vue-tsc reports a
//! wrong prop on it, so `vize check` must as well.
use super::{
    Command, Path, corsa_requirement, link_workspace_vue, resolve_test_corsa_path, unique_case_dir,
    workspace_root,
};

const FIXTURE: &str = "tests/_fixtures/differential/typechecker/nuxt-pnpm-store-components";
const STORE: &str = "node_modules/.pnpm/kit@1.0.0/node_modules/kit";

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

#[cfg(unix)]
#[test]
fn components_declared_in_a_pnpm_store_entry_keep_their_props() {
    let Some(runtime) = corsa_requirement::required_or_skip(resolve_test_corsa_path()) else {
        return;
    };
    let fixture = workspace_root().join(FIXTURE);
    let project = unique_case_dir("nuxt-pnpm-store-components");
    let _ = std::fs::remove_dir_all(&project);
    let store = project.join(STORE);
    for dir in [
        project.join("app"),
        project.join(".nuxt/types"),
        store.join("dist/components"),
    ] {
        std::fs::create_dir_all(dir).unwrap();
    }
    link_workspace_vue(&project).unwrap();
    std::os::unix::fs::symlink(
        ".pnpm/kit@1.0.0/node_modules/kit",
        project.join("node_modules/kit"),
    )
    .unwrap();
    for (input, output) in [
        ("tsconfig.json.txt", project.join("tsconfig.json")),
        ("nuxt.config.ts.txt", project.join("nuxt.config.ts")),
        ("nuxt.d.ts.txt", project.join(".nuxt/nuxt.d.ts")),
        (
            "components.d.ts.txt",
            project.join(".nuxt/types/components.d.ts"),
        ),
        ("Reported.vue.txt", project.join("app/Reported.vue")),
        ("Valid.vue.txt", project.join("app/Valid.vue")),
        ("kit-package.json.txt", store.join("package.json")),
        ("kit-app.d.ts.txt", store.join("app.d.ts")),
        ("kit-index.d.ts.txt", store.join("dist/index.d.ts")),
        ("kit-time.vue.txt", store.join("dist/components/time.vue")),
        (
            "kit-time.vue.d.ts.txt",
            store.join("dist/components/time.vue.d.ts"),
        ),
        (
            "kit-badge.d.ts.txt",
            store.join("dist/components/badge.d.ts"),
        ),
    ] {
        std::fs::copy(fixture.join(input), output).unwrap();
    }

    // vue-tsc 3.4.1 reports exactly these two rows for the same project.
    assert_eq!(
        run(&project, &runtime),
        (
            Some(1),
            vec![
                "Reported.vue error:2:13 [TS2322] Type '{}' is not assignable to type 'string | number | Date'."
                    .to_owned(),
                "Reported.vue error:3:14 [TS2322] Type 'number' is not assignable to type 'string'."
                    .to_owned(),
            ]
        )
    );
    std::fs::remove_dir_all(project).unwrap();
}
