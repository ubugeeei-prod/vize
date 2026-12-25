//! The checker may stop analyzing a file and say so on generated code. Such a
//! file was not fully checked, so `vize check` must not call it clean.
#![expect(clippy::disallowed_types, reason = "fixtures use std strings")]

use crate::support::corsa_requirement;
use serde_json::json;
use std::process::Command;

macro_rules! fixture {
    ($name:literal) => {
        (
            concat!("src/", $name),
            include_str!(concat!(
                "../../../tests/_fixtures/differential/typechecker/checker-give-ups/",
                $name,
                ".txt"
            )),
        )
    };
}

#[test]
fn a_file_the_checker_gave_up_on_is_not_reported_clean() {
    let Some(corsa_path) = corsa_requirement::required_or_skip(
        std::env::var_os("CORSA_PATH").map(|path| path.to_string_lossy().into_owned()),
    ) else {
        return;
    };
    let root = tempfile::tempdir().unwrap();
    std::fs::create_dir(root.path().join("src")).unwrap();
    for (path, content) in [
        ("package.json", r#"{"private":true,"type":"module"}"#),
        (
            "tsconfig.json",
            r#"{"compilerOptions":{"strict":true,"noEmit":true,"target":"ESNext","module":"ESNext","moduleResolution":"bundler","skipLibCheck":true,"lib":["ESNext","DOM"],"types":[]},"include":["src"]}"#,
        ),
        fixture!("Complexity.vue"),
        fixture!("Listener.vue"),
        fixture!("Table.vue"),
        fixture!("TooLarge.vue"),
        fixture!("types.ts"),
    ] {
        std::fs::write(root.path().join(path), content).unwrap();
    }
    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(root.path())
        .env("CORSA_PATH", &corsa_path)
        .args(["check", "src", "--quiet", "--format", "json"])
        .output()
        .unwrap();
    assert_eq!(output.status.code(), Some(1), "{output:?}");
    let report: serde_json::Value = serde_json::from_slice(&output.stdout).unwrap();
    assert_eq!(
        report["files"],
        json!([
            {
                "file": "src/Complexity.vue",
                // On the tag of the component whose props were compared.
                "diagnostics": ["error:7:4 [TS2859] Excessive complexity comparing types '{ listener: Given; }' and '{ readonly listener?: Expected | undefined; } & VNodeProps & AllowedComponentProps & ComponentCustomProps & Record<...>'. (source: <Listener v-bind=\"{ listener: given }\" />)"]
            },
            { "file": "src/Listener.vue", "diagnostics": [] },
            { "file": "src/Table.vue", "diagnostics": [] },
            {
                "file": "src/TooLarge.vue",
                // No tag belongs to this one, so it is on the template.
                "diagnostics": ["error:7:11 [TS2799] Vize internal error: the type-check code generated for this file made the checker give up (TS2799). Types in this and other files may be degraded. Please report this file to Vize."]
            },
            { "file": "src/types.ts", "diagnostics": [] }
        ]),
        "{report:#}"
    );
}
