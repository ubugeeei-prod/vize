#![cfg(test)]

use crate::{
    lint_rule_options_casing_cli::{output_details, temp_project_dir, write_project_file},
    support::{config_refusal, vite_config},
};
use std::{
    fs,
    path::Path,
    process::{Command, Output},
};

fn lint(root: &Path, policy: Option<&str>) -> Output {
    let mut linter = serde_json::json!({
        "preset": "incremental",
        "rules": { "script/no-boolean-default": "error" },
    });
    if let Some(policy) = policy {
        linter["ruleOptions"] = serde_json::json!({ "script/no-boolean-default": policy });
    }
    write_project_file(
        root,
        "vite.config.mjs",
        &vite_config::source(&serde_json::json!({ "linter": linter }).to_string()),
    );
    Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(root)
        .env("NODE_OPTIONS", config_refusal::NODE_OPTIONS)
        .args([
            "lint",
            "--config",
            "vite.config.mjs",
            "--format",
            "json",
            "src/BooleanDefaults.vue",
        ])
        .output()
        .unwrap()
}

fn messages(output: &Output) -> Vec<serde_json::Value> {
    assert_eq!(output.status.code(), Some(1), "{}", output_details(output));
    assert!(output.stderr.is_empty(), "{}", output_details(output));
    let reports: serde_json::Value = serde_json::from_slice(&output.stdout).unwrap();
    reports[0]["messages"].as_array().unwrap().clone()
}

#[test]
fn the_public_config_policy_reaches_imported_macro_types_and_keeps_original_ranges() {
    let root = temp_project_dir();
    write_project_file(
        &root,
        "src/types.ts",
        "export interface Props { off?: boolean; on?: boolean }\n",
    );
    let source = "<script setup lang=\"ts\">\nimport type { Props } from './types';\nconst marker = '😀';\nwithDefaults(defineProps<Props>(), { off: false, on: true });\n</script>\n";
    write_project_file(&root, "src/BooleanDefaults.vue", source);
    let original = messages(&lint(&root, None));
    assert_eq!(original.len(), 2, "{original:#?}");
    assert_eq!(messages(&lint(&root, Some("no-default"))), original);
    let configured = messages(&lint(&root, Some("default-false")));
    assert_eq!(configured.len(), 1, "{configured:#?}");
    let diagnostic = &configured[0];
    assert_eq!(diagnostic["ruleId"], "script/no-boolean-default");
    assert_eq!(
        diagnostic["message"],
        "[vize:script/no-boolean-default] Boolean prop should only be defaulted to false."
    );
    let offset = source.find("true").unwrap();
    let line = source[..offset]
        .bytes()
        .filter(|byte| *byte == b'\n')
        .count()
        + 1;
    let column = offset - source[..offset].rfind('\n').unwrap();
    assert_eq!(diagnostic["line"], line);
    assert_eq!(diagnostic["column"], column);
    assert_eq!(diagnostic["endLine"], line);
    assert_eq!(diagnostic["endColumn"], column + 4);
    assert!(diagnostic.get("fix").is_none_or(serde_json::Value::is_null));
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn the_cli_refuses_unknown_boolean_default_policies_before_linting() {
    let root = temp_project_dir();
    write_project_file(
        &root,
        "src/BooleanDefaults.vue",
        "<script>export default { props: { off: { type: Boolean, default: false } } }</script>\n",
    );
    let output = lint(&root, Some("allow-false"));
    config_refusal::assert_error(
        &output,
        Path::new("vite.config.mjs"),
        &root,
        "TypeError: vue.linter.ruleOptions.script/no-boolean-default: unsupported native option value",
        2,
    );
    fs::remove_dir_all(root).unwrap();
}
