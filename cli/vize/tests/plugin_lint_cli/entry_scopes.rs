//! Entries share the built-in declaration-ordered file policy and one JS host.
use super::{BUTTON, fs, json, plugin_messages, project, receipt, todo_list, vize};

fn scoped(rules: &str, entries: &str) -> tempfile::TempDir {
    let dir = project(rules, "{ token: \"$brand\" }");
    let path = dir.path().join("vite.config.mjs");
    let config = fs::read_to_string(&path).unwrap();
    let marker = "export default { vue: {";
    assert_eq!(config.matches(marker).count(), 1);
    let replacement = vize_shared_lib::cstr!("export default {{ vue: {{ entries: {entries}, ");
    fs::write(path, config.replace(marker, replacement.as_str())).unwrap();
    for file in ["Disabled.vue", "Warning.vue", "Error.vue", "Outside.vue"] {
        fs::write(dir.path().join(file), BUTTON).unwrap();
    }
    dir
}

#[test]
fn entry_severities_override_root_and_later_matching_entries_win() {
    let dir = scoped(
        r#"{ "@acme/design/no-raw-color": "error", "team-conventions/no-index-key": "off" }"#,
        include_str!(
            "../../../../tests/_fixtures/differential/linter/plugin-rule-entry-scopes-14656/entries.json"
        ),
    );
    let output = vize(
        dir.path(),
        &[
            "lint",
            "Disabled.vue",
            "Warning.vue",
            "Error.vue",
            "--format",
            "json",
            "--profile",
        ],
    );
    assert_eq!(
        output.status.code(),
        Some(1),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    assert_eq!(
        plugin_messages(&output),
        json!([
            [
                "Error.vue",
                "@acme/design/no-raw-color",
                2,
                "[vize:@acme/design/no-raw-color] Use $brand instead of 'red'.",
                2,
                11,
                2,
                25
            ],
            [
                "Warning.vue",
                "@acme/design/no-raw-color",
                1,
                "[vize:@acme/design/no-raw-color] Use $brand instead of 'red'.",
                2,
                11,
                2,
                25
            ]
        ])
    );
    assert_eq!(receipt(&output)["processes"], 1);
    assert_eq!(receipt(&output)["crossings"], 2);
    assert_eq!(receipt(&output)["documents"], 2);
    assert_eq!(dir.path().join("batches.log").exists(), false);
}

#[test]
fn root_off_can_be_enabled_by_an_entry_and_ignored_matches_stay_off() {
    let dir = scoped(
        r#"{ "@acme/design/no-raw-color": "off", "team-conventions/no-index-key": "off" }"#,
        r#"[{ files: ["*.vue"], ignores: ["Disabled.vue", "Outside.vue"], linter: { rules: { "@acme/design/no-raw-color": "warn" } } }]"#,
    );
    let output = vize(
        dir.path(),
        &[
            "lint",
            "Disabled.vue",
            "Outside.vue",
            "Warning.vue",
            "--format",
            "json",
            "--profile",
        ],
    );
    assert_eq!(
        plugin_messages(&output),
        json!([[
            "Warning.vue",
            "@acme/design/no-raw-color",
            1,
            "[vize:@acme/design/no-raw-color] Use $brand instead of 'red'.",
            2,
            11,
            2,
            25
        ]])
    );
    assert_eq!(receipt(&output)["crossings"], 1);
    assert_eq!(receipt(&output)["documents"], 1);
}

#[test]
fn fix_uses_each_file_policy_and_skips_the_empty_relint_batch() {
    let dir = scoped(
        r#"{ "@acme/design/no-raw-color": "error", "team-conventions/no-index-key": "off" }"#,
        r#"[{ files: ["Disabled.vue"], linter: { rules: { "@acme/design/no-raw-color": "off" } } }]"#,
    );
    let output = vize(
        dir.path(),
        &[
            "lint",
            "Disabled.vue",
            "Error.vue",
            "--fix",
            "--format",
            "json",
            "--profile",
        ],
    );
    assert_eq!(plugin_messages(&output), json!([]));
    assert_eq!(
        fs::read_to_string(dir.path().join("Disabled.vue")).unwrap(),
        BUTTON
    );
    assert_eq!(
        fs::read_to_string(dir.path().join("Error.vue")).unwrap(),
        "<template>\n  <button color>Go</button>\n</template>\n"
    );
    assert_eq!(receipt(&output)["processes"], 1);
    // Re-lint still lowers Error.vue, but the fix removed its only binding.
    assert_eq!(receipt(&output)["crossings"], 1);
    assert_eq!(receipt(&output)["documents"], 2);
}

#[test]
fn unknown_plugin_ids_in_entries_are_still_configuration_errors() {
    let dir = scoped(
        "{}",
        r#"[{ files: ["*.vue"], linter: { rules: { "@acme/design/typo": "off" } } }]"#,
    );
    let output = vize(dir.path(), &["lint", "Button.vue"]);
    assert_eq!(output.status.code(), Some(2));
    assert_eq!(
        String::from_utf8_lossy(&output.stderr).lines().last(),
        Some("  entries[].linter.rules: @acme/design/typo")
    );
}

#[test]
fn adapted_v1_rules_follow_entry_levels_without_visiting_disabled_files() {
    let dir = scoped(
        r#"{ "@acme/design/no-raw-color": "off" }"#,
        r#"[
            { files: ["Disabled.vue"], linter: { rules: { "team-conventions/no-index-key": "off" } } },
            { files: ["Error.vue"], linter: { rules: { "team-conventions/no-index-key": "error" } } }
        ]"#,
    );
    for file in ["Disabled.vue", "Error.vue"] {
        fs::write(dir.path().join(file), todo_list()).unwrap();
    }
    let output = vize(
        dir.path(),
        &[
            "lint",
            "Disabled.vue",
            "Error.vue",
            "--format",
            "json",
            "--profile",
        ],
    );
    assert_eq!(
        plugin_messages(&output),
        json!([
            [
                "Error.vue",
                "team-conventions/no-index-key",
                2,
                "[vize:team-conventions/no-index-key] Don't key a v-for by its index `i`; use a stable id such as `cell.id`.",
                4,
                42,
                4,
                50
            ],
            [
                "Error.vue",
                "team-conventions/no-index-key",
                2,
                "[vize:team-conventions/no-index-key] Don't key a v-for by its index `index`; use a stable id such as `todo.id`.",
                8,
                40,
                8,
                52
            ]
        ])
    );
    assert_eq!(receipt(&output)["jobs"][0]["batches"], 1);
    assert_eq!(receipt(&output)["documents"], 1);
    assert_eq!(receipt(&output)["crossings"], 1);
    assert_eq!(receipt(&output)["processes"], 1);
}

#[test]
fn reported_wrapper_component_is_exempt_with_inline_config_disabled() {
    let dir = tempfile::tempdir().unwrap();
    let fixtures = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../tests/_fixtures/differential/linter/plugin-rule-entry-scopes-14656");
    let sdk = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../linter/plugin-sdk");
    let installed = dir.path().join("node_modules/@vizejs/plugin-sdk");
    fs::create_dir_all(&installed).unwrap();
    for entry in fs::read_dir(sdk).unwrap() {
        let entry = entry.unwrap();
        if entry.file_type().unwrap().is_file() {
            fs::copy(entry.path(), installed.join(entry.file_name())).unwrap();
        }
    }
    fs::create_dir(dir.path().join("src")).unwrap();
    for (input, output) in [
        ("rule.mjs.txt", "rule.mjs"),
        ("vite.config.js.txt", "vite.config.js"),
        ("Alert.vue.txt", "src/Alert.vue"),
        ("Page.vue.txt", "src/Page.vue"),
    ] {
        fs::copy(fixtures.join(input), dir.path().join(output)).unwrap();
    }
    let output = vize(
        dir.path(),
        &[
            "lint",
            "src",
            "--no-inline-config",
            "--format",
            "json",
            "--profile",
        ],
    );
    assert_eq!(
        output.status.code(),
        Some(1),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    let result: serde_json::Value = serde_json::from_slice(&output.stdout).unwrap();
    let reports: Vec<_> = result
        .as_array()
        .unwrap()
        .iter()
        .flat_map(|file| {
            file["messages"]
                .as_array()
                .unwrap()
                .iter()
                .filter(|message| message["ruleId"] == "team/no-ualert")
                .map(|message| {
                    json!([
                        file["file"],
                        message["ruleId"],
                        message["severity"],
                        message["message"],
                        message["line"],
                        message["column"],
                        message["endLine"],
                        message["endColumn"]
                    ])
                })
        })
        .collect();
    assert_eq!(
        reports,
        [json!([
            "src/Page.vue",
            "team/no-ualert",
            2,
            "[vize:team/no-ualert] Use <Alert>, not UAlert.",
            2,
            3,
            2,
            23
        ])]
    );
    assert_eq!(receipt(&output)["documents"], 1);
    assert_eq!(receipt(&output)["crossings"], 1);
    for (input, output) in [
        ("Alert.vue.txt", "src/Alert.vue"),
        ("Page.vue.txt", "src/Page.vue"),
    ] {
        assert_eq!(
            fs::read(dir.path().join(output)).unwrap(),
            fs::read(fixtures.join(input)).unwrap()
        );
    }
}
