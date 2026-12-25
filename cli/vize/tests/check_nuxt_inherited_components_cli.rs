//! Components Nuxt 4 declares on an interface `GlobalComponents` extends are
//! typed through the file's own aliases (`LazyComponent<T>`).
#![cfg(test)]
#![expect(clippy::disallowed_methods, reason = "fixtures use std strings")]
#![expect(clippy::disallowed_types, reason = "fixtures use std strings")]
#![expect(clippy::disallowed_macros, reason = "fixtures use std strings")]

use std::process::Command;

use crate::check_canon_recent_issues_cli::{
    link_workspace_vue, resolve_test_corsa_path, unique_case_dir, workspace_root,
};
use crate::support::corsa_requirement;

const FIXTURE: &str = "tests/_fixtures/differential/typechecker/nuxt-inherited-global-components";
const FILES: &[(&str, &str)] = &[
    ("tsconfig.json.txt", "tsconfig.json"),
    ("nuxt.config.ts.txt", "nuxt.config.ts"),
    ("nuxt.d.ts.txt", ".nuxt/nuxt.d.ts"),
    ("imports.d.ts.txt", ".nuxt/types/imports.d.ts"),
    ("components.d.ts.txt", ".nuxt/types/components.d.ts"),
    ("link.d.ts.txt", "node_modules/nuxt-kit/link.d.ts"),
    ("TheGreeting.vue.txt", "app/components/TheGreeting.vue"),
    ("App.vue.txt", "app/App.vue"),
];

#[test]
fn nuxt_components_inherited_by_global_components_check_their_props() {
    let Some(corsa_path) = corsa_requirement::required_or_skip(resolve_test_corsa_path()) else {
        return;
    };
    let project = unique_case_dir("nuxt-inherited-global-components");
    let _ = std::fs::remove_dir_all(&project);
    std::fs::create_dir_all(&project).unwrap();
    link_workspace_vue(&project).unwrap();
    for (source, target) in FILES {
        let target = project.join(target);
        std::fs::create_dir_all(target.parent().unwrap()).unwrap();
        std::fs::copy(workspace_root().join(FIXTURE).join(source), target).unwrap();
    }
    {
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
                "App.vue error:7:17 [TS2322] Type 'number' is not assignable to type 'string'.",
                "App.vue error:9:21 [TS2322] Type 'number' is not assignable to type 'string'.",
                "App.vue error:10:4 [TS2345] Missing required prop `name`.",
                "App.vue error:12:14 [TS2322] Type 'number' is not assignable to type 'string'.",
                "App.vue error:13:20 [TS2322] Type 'string' is not assignable to type 'boolean | undefined'.",
                "App.vue error:14:4 [TS2345] Missing required prop `to`.",
            ]
        );
    }
    let _ = std::fs::remove_dir_all(&project);
}
