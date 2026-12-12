//! Ordinary source overrides cannot change an HTML/TSRX original's effective configuration.
use std::{fs, path::Path};

use serde_json::json;

use super::super::{HostProfile, RefusalKind, Request, override_scope, select, select_tsrx};

const REPORTED: &[u8] = include_bytes!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/lint/oxlint-nonparticipating-overrides/reported-config.json"
));

#[test]
fn positive_ordinary_source_suffixes_exclude_every_native_original() {
    for pattern in [
        "tests/**/*.ts",
        "**/tests/**/*.ts",
        "./tests/**/*.ts",
        "src/**/testing/**/*.ts",
        "**/testing/**/*.ts",
        "**/*.js",
        "**/*.jsx",
        "**/*.mjs",
        "**/*.cjs",
        "**/*.tsx",
        "**/*.mts",
        "**/*.cts",
        "**/*.vue",
        "src/ordinary.html.ts",
    ] {
        assert!(
            override_scope::excludes_native_originals(&json!([
                {"files":[pattern], "rules":{"typescript/no-non-null-assertion":"error"}}
            ])),
            "{pattern}"
        );
    }
    assert!(override_scope::excludes_native_originals(&json!([])));
    for value in [
        json!(null),
        json!({}),
        json!([null]),
        json!([{}]),
        json!([{"files":[]}]),
        json!([{"files":[null]}]),
        json!([{"files":["**/*.ts", "**/*.html"]}]),
        json!([{"files":["**/*.ts"],"rules":null}]),
        json!([{"files":["**/*.ts"],"extends":[]}]),
    ] {
        assert!(
            !override_scope::excludes_native_originals(&value),
            "{value}"
        );
    }
    for pattern in [
        "*.html",
        "**/*.htm",
        "**/*.tsrx",
        "**/*",
        "!**/*.ts",
        " **/*.ts",
        "**/*.{html,ts}",
        "**/*.[tj]s",
        "**/*.?s",
        "src\\**\\*.ts",
        "../outside.ts",
        "/outside.ts",
        "src//*.ts",
        "",
    ] {
        assert!(
            !override_scope::excludes_native_originals(&json!([
                {"files":[pattern], "rules":{}}
            ])),
            "{pattern}"
        );
    }
}

#[test]
fn reported_overrides_preserve_original_selection_bytes_and_refusals_on_every_host() {
    let directory = tempfile::tempdir().unwrap();
    let root = directory.path();
    fs::create_dir(root.join(".git")).unwrap();
    fs::create_dir(root.join("src")).unwrap();
    let config = root.join(".oxlintrc.json");
    fs::write(&config, REPORTED).unwrap();
    let html = b"<div>original HTML</div>\n";
    let tsrx = b"const original = <div />;\n";
    fs::write(root.join("src/Original.html"), html).unwrap();
    fs::write(root.join("src/Original.tsrx"), tsrx).unwrap();
    fs::write(root.join("src/ordinary.ts"), "export const ready = true;\n").unwrap();
    for host in [
        HostProfile::Oxlint178,
        HostProfile::Oxlint181,
        HostProfile::Oxlint186,
        HostProfile::Oxlint196,
    ] {
        let request = || Request {
            cwd: root,
            literal_target: "src",
            root_json: &config,
            host,
            no_ignore: false,
            cli_ignore_patterns: &[],
            custom_ignore_filename: ".eslintignore",
        };
        for (selected, expected, bytes) in [
            (
                select(request()).unwrap(),
                "src/Original.html",
                html.as_slice(),
            ),
            (
                select_tsrx(request(), REPORTED).unwrap(),
                "src/Original.tsrx",
                tsrx.as_slice(),
            ),
        ] {
            assert_eq!(selected.originals.len(), 1);
            assert_eq!(selected.originals[0].cwd_relative, Path::new(expected));
            assert_eq!(selected.originals[0].bytes, bytes);
            let original_config = selected
                .sources
                .iter()
                .find(|source| source.path == config)
                .unwrap();
            assert_eq!(original_config.bytes.as_deref(), Some(REPORTED));
        }
        for (bytes, kind) in [
            (
                br#"{"overrides":[{"files":["**/*.html"],"rules":{}}]}"#.as_slice(),
                RefusalKind::ConfigOverrides,
            ),
            (
                br#"{"overrides":[{"files":["!**/*.ts"],"rules":{}}]}"#.as_slice(),
                RefusalKind::ConfigOverrides,
            ),
            (
                br#"{"extends":[],"overrides":[{"files":["**/*.ts"],"rules":{}}]}"#.as_slice(),
                RefusalKind::ConfigInheritance,
            ),
        ] {
            fs::write(&config, bytes).unwrap();
            let refusal = select(request()).unwrap_err();
            assert_eq!(refusal.original_bytes.as_deref(), Some(bytes));
            assert_eq!(refusal.kind, kind);
        }
        fs::write(&config, REPORTED).unwrap();
    }
    assert_eq!(fs::read(root.join("src/Original.html")).unwrap(), html);
    assert_eq!(fs::read(root.join("src/Original.tsrx")).unwrap(), tsrx);
}
