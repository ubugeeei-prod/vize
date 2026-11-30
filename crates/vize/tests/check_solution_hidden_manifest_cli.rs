//! The installed declarations Nuxt's hidden manifest references load when
//! `vize check` starts from the solution.
#![cfg(test)]
#![expect(clippy::disallowed_methods, reason = "fixtures use std strings")]
#![expect(clippy::disallowed_types, reason = "fixtures use std strings")]
#![expect(clippy::disallowed_macros, reason = "fixtures use std strings")]

use std::process::Command;

use crate::check_canon_recent_issues_cli::{
    link_workspace_vue, resolve_test_corsa_path, unique_case_dir, workspace_root,
};
use crate::support::corsa_requirement;

const FIXTURE: &str = "tests/_fixtures/differential/typechecker/solution-hidden-manifest";
const FILES: &[(&str, &str)] = &[
    ("tsconfig.json.txt", "tsconfig.json"),
    ("nuxt.config.ts.txt", "nuxt.config.ts"),
    ("tsconfig.app.json.txt", ".nuxt/tsconfig.app.json"),
    ("nuxt.d.ts.txt", ".nuxt/nuxt.d.ts"),
    ("app.d.ts.txt", ".nuxt/types/app.d.ts"),
    ("imports.d.ts.txt", ".nuxt/types/imports.d.ts"),
    (
        "server-kit-package.json.txt",
        "node_modules/server-kit/package.json",
    ),
    (
        "server-kit-augments.d.mts.txt",
        "node_modules/server-kit/dist/augments.d.mts",
    ),
    (
        "runtime-kit-package.json.txt",
        "node_modules/runtime-kit/package.json",
    ),
    (
        "runtime-kit-index.d.ts.txt",
        "node_modules/runtime-kit/index.d.ts",
    ),
    ("App.vue.txt", "app/App.vue"),
];

#[test]
fn a_solution_run_loads_what_the_hidden_nuxt_manifest_references() {
    let Some(corsa_path) = corsa_requirement::required_or_skip(resolve_test_corsa_path()) else {
        return;
    };
    let project = unique_case_dir("solution-hidden-manifest");
    let _ = std::fs::remove_dir_all(&project);
    std::fs::create_dir_all(&project).unwrap();
    link_workspace_vue(&project).unwrap();
    for (source, target) in FILES {
        let target = project.join(target);
        std::fs::create_dir_all(target.parent().unwrap()).unwrap();
        std::fs::copy(workspace_root().join(FIXTURE).join(source), target).unwrap();
    }
    // The solution, a file it owns, and its config selected directly check
    // the same program.
    for args in [
        vec!["check", "--format", "json"],
        vec!["check", "app/App.vue", "--format", "json"],
        vec![
            "check",
            "--tsconfig",
            ".nuxt/tsconfig.app.json",
            "--format",
            "json",
        ],
    ] {
        let output = Command::new(env!("CARGO_BIN_EXE_vize"))
            .current_dir(&project)
            .env("CORSA_PATH", &corsa_path)
            .args(&args)
            .output()
            .unwrap();
        let json: serde_json::Value = serde_json::from_slice(&output.stdout)
            .unwrap_or_else(|error| panic!("{error}\n{}", String::from_utf8_lossy(&output.stderr)));
        let diagnostics: Vec<String> = json["files"]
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
                        let name = name.rsplit('/').next().unwrap();
                        format!("{name} {}", text.split(" (source:").next().unwrap())
                    })
            })
            .collect();
        assert_eq!(
            diagnostics,
            [
                "App.vue error:6:7 [TS2322] Type 'string' is not assignable to type 'number'.",
                "App.vue error:7:24 [TS2339] Property 'client' does not exist on type 'RuntimeConfig'.",
            ],
            "{args:?}"
        );
    }
    let _ = std::fs::remove_dir_all(&project);
}
