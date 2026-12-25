//! TSX attributes of a component whose props are a union, through `vize check`.
//! Each element satisfies the required props of one member, as vue-tsc 3.3.14
//! checks. A spread value that another member declares is checked too, which
//! vue-tsc leaves unchecked.
#![cfg(test)]
#![expect(clippy::disallowed_methods, reason = "fixtures use std strings")]
#![expect(clippy::disallowed_types, reason = "fixtures use std strings")]
use crate::check_canon_recent_issues_cli::{
    link_workspace_vue, resolve_test_corsa_path, unique_case_dir, workspace_root,
};
use crate::check_registered_components_cli::copy_pinned_project;
use crate::support::corsa_requirement;

use std::{path::Path, process::Command};

const FIXTURE: &str = "tests/_fixtures/differential/typechecker/tsx-union-required-props";

/// Where and what: `line:column code`, in file order.
fn rows(project_root: &Path, corsa_path: &Path, tsconfig: &str) -> Vec<String> {
    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(project_root)
        .env("CORSA_PATH", corsa_path)
        .args(["check", "--tsconfig", tsconfig, "--format", "json"])
        .output()
        .unwrap();
    let json: serde_json::Value = serde_json::from_slice(&output.stdout).unwrap();
    json["files"]
        .as_array()
        .unwrap()
        .iter()
        .flat_map(|file| {
            let name = file["file"].as_str().unwrap().replace('\\', "/");
            file["diagnostics"]
                .as_array()
                .unwrap()
                .iter()
                .map(move |row| {
                    let row = row.as_str().unwrap().trim_start_matches("error:");
                    let head = row.split(']').next().unwrap().replace('[', "");
                    format!("{name}:{head}")
                })
        })
        .collect()
}

/// vue-tsc reports every row but 32:29, at the same line and column (as TS2322).
const EXPECTED: [&str; 10] = [
    "src/use.tsx:28:25 TS2345",
    "src/use.tsx:29:31 TS2345",
    "src/use.tsx:30:33 TS2345",
    "src/use.tsx:31:40 TS2322",
    "src/use.tsx:32:29 TS2345",
    "src/use.tsx:33:28 TS2345",
    "src/use.tsx:34:42 TS2353",
    "src/use.tsx:35:52 TS2353",
    "src/use.tsx:36:48 TS2353",
    "src/use.tsx:37:33 TS2345",
];

#[test]
fn check_tsx_requires_the_props_of_one_union_member() {
    let Some(corsa_path) = corsa_requirement::required_or_skip(resolve_test_corsa_path()) else {
        return;
    };
    let project_root = unique_case_dir("tsx-union-required-props");
    let _ = std::fs::remove_dir_all(&project_root);
    copy_pinned_project(&workspace_root().join(FIXTURE), &project_root);
    link_workspace_vue(&project_root).unwrap();
    for tsconfig in ["tsconfig.json", "tsconfig.exact.json"] {
        assert_eq!(
            rows(&project_root, &corsa_path, tsconfig),
            EXPECTED,
            "{tsconfig}"
        );
    }
    let _ = std::fs::remove_dir_all(&project_root);
}
