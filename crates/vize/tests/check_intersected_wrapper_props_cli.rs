//! A component typed as a wrapper intersected with a generated SFC (the shape
//! of Nuxt's lazy components) accepts the wrapper's props beside the SFC's own.
#![cfg(test)]
#![expect(clippy::disallowed_methods, reason = "fixtures use std strings")]
#![expect(clippy::disallowed_types, reason = "fixtures use std strings")]
#![expect(clippy::disallowed_macros, reason = "fixtures use std strings")]

use std::process::Command;

use crate::check_canon_recent_issues_cli::{
    link_workspace_vue, resolve_test_corsa_path, unique_case_dir, workspace_root,
};
use crate::support::corsa_requirement;

const FIXTURE: &str = "tests/_fixtures/differential/typechecker/intersected-wrapper-props";
const FILES: &[(&str, &str)] = &[
    ("tsconfig.json.txt", "tsconfig.json"),
    ("App.vue.txt", "src/App.vue"),
    ("Bare.vue.txt", "src/Bare.vue"),
    ("Emit.vue.txt", "src/Emit.vue"),
    ("Foo.vue.txt", "src/Foo.vue"),
    ("Opt.vue.txt", "src/Opt.vue"),
    ("wrap.ts.txt", "src/wrap.ts"),
];

#[test]
fn wrapper_props_check_like_vue_tsc_in_either_order() {
    let Some(corsa_path) = corsa_requirement::required_or_skip(resolve_test_corsa_path()) else {
        return;
    };
    let project = unique_case_dir("intersected-wrapper-props");
    let _ = std::fs::remove_dir_all(&project);
    std::fs::create_dir_all(&project).unwrap();
    link_workspace_vue(&project).unwrap();
    for (source, target) in FILES {
        let target = project.join(target);
        std::fs::create_dir_all(target.parent().unwrap()).unwrap();
        std::fs::copy(workspace_root().join(FIXTURE).join(source), target).unwrap();
    }
    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&project)
        .env("CORSA_PATH", &corsa_path)
        .args(["check", "--format", "json"])
        .output()
        .unwrap();
    let json: serde_json::Value = serde_json::from_slice(&output.stdout)
        .unwrap_or_else(|error| panic!("{error}\n{}", String::from_utf8_lossy(&output.stderr)));
    let diagnostics: Vec<String> = json["files"]
        .as_array()
        .unwrap()
        .iter()
        .flat_map(|file| file["diagnostics"].as_array().unwrap().iter())
        .map(|diagnostic| {
            let text = diagnostic.as_str().unwrap();
            let head = text.split(" (source:").next().unwrap();
            head.split(" Object literal").next().unwrap().to_owned()
        })
        .collect();
    let _ = std::fs::remove_dir_all(&project);
    // vue-tsc 3.3.14 reports every row but two: a wrapper over an authored
    // Options component keeps that component's own props only (lines 20-21),
    // which is what the checker reported before wrapper props were read.
    assert_eq!(
        diagnostics,
        [
            "error:9:4 [TS2345] Missing required prop `hydrateMode`.",
            "error:10:4 [TS2345] Missing required prop `title`.",
            "error:11:22 [TS2322] Type '\"c\"' is not assignable to type '\"a\" | \"b\"'.",
            "error:12:13 [TS2322] Type 'number' is not assignable to type 'string'.",
            "error:13:39 [TS2353]",
            "error:14:30 [TS2353]",
            "error:16:16 [TS2322] Type 'number' is not assignable to type 'string'.",
            "error:17:42 [TS2353]",
            "error:19:30 [TS2353]",
            "error:20:22 [TS2353]",
            "error:21:22 [TS2353]",
            "error:23:25 [TS2353]",
        ]
    );
}
