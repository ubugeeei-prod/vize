//! Public tools consume project settings without a dedicated Vize config (#8371).
#![cfg(test)]
use crate::support::corsa_path;
use crate::support::corsa_requirement;
#[cfg(all(feature = "maestro", feature = "glyph"))]
mod lsp;
#[cfg(all(feature = "maestro", feature = "glyph"))]
use crate::support::lsp_process;
#[cfg(feature = "glyph")]
mod css_quotes;
#[cfg(all(feature = "maestro", feature = "glyph"))]
mod nested_lsp;
#[cfg(feature = "glyph")]
mod normalizers;
#[cfg(feature = "glyph")]
mod object_wrap;
mod root;
mod support;
mod typecheck;
mod types_only_vite;
#[cfg(feature = "glyph")]
mod vue_version_modes;

use serde_json::{Value, json};
use std::fs;
#[cfg(feature = "glyph")]
use support::formatted;
use support::{assert_no_dedicated_config, assert_success, project, run, write};

#[test]
fn compiler_reads_whitespace_and_custom_elements_from_vite() {
    let project = project();
    let root = project.path();
    assert_success(&run(root, &["build", "App.vue", "-o", "configured"]));
    let configured = fs::read_to_string(root.join("configured/App.js")).unwrap();
    insta::assert_snapshot!("project_settings_build_vite", configured);

    assert_success(&run(
        root,
        &["build", "App.vue", "-o", "defaults", "--no-config"],
    ));
    let defaults = fs::read_to_string(root.join("defaults/App.js")).unwrap();
    insta::assert_snapshot!("project_settings_build_defaults", defaults);
    assert_ne!(configured, defaults);
    assert_no_dedicated_config(root);
    assert_eq!(
        fs::read_to_string(root.join("vite.config.mjs")).unwrap(),
        support::SETTINGS.as_str()
    );
}

#[test]
fn configured_lint_rule_changes_the_public_diagnostic_and_can_be_overridden() {
    let project = project();
    let root = project.path();
    let configured = run(root, &["lint", "Image.vue", "--format", "json"]);
    let report: Value = serde_json::from_slice(&configured.stdout).unwrap();
    assert_eq!(configured.status.code(), Some(1), "{configured:?}");
    insta::assert_snapshot!(
        "project_settings_lint_vite",
        serde_json::to_string_pretty(&support::normalized_report(root, report)).unwrap()
    );

    let manual = root.join("manual.json");
    fs::write(
        &manual,
        serde_json::to_vec(
            &json!({"vue":{"linter":{"preset":"essential","rules":{"a11y/alt-text":"off"}}}}),
        )
        .unwrap(),
    )
    .unwrap();
    let overridden = run(
        root,
        &[
            "lint",
            "Image.vue",
            "--format",
            "json",
            "--config",
            manual.to_str().unwrap(),
        ],
    );
    // The independent component-name error stays reported when alt-text is off.
    assert_eq!(overridden.status.code(), Some(1), "{overridden:?}");
    let report: Value = serde_json::from_slice(&overridden.stdout).unwrap();
    insta::assert_snapshot!(
        "project_settings_lint_override",
        serde_json::to_string_pretty(&support::normalized_report(root, report)).unwrap()
    );
    assert_no_dedicated_config(root);
}

#[cfg(feature = "glyph")]
#[test]
fn formatter_applies_vite_settings_and_explicit_cli_switches() {
    let project = project();
    let root = project.path();
    let configured = formatted(root, &[]);
    assert_eq!(configured.as_str(), support::PRESERVED_SINGLE);
    let defaults = formatted(root, &["--no-config"]);
    assert_eq!(defaults.as_str(), support::FORMATTED_DOUBLE);
    let cli_override = formatted(root, &["--single-quote=false"]);
    assert_eq!(cli_override.as_str(), support::PRESERVED_DOUBLE);
    assert_no_dedicated_config(root);
}

#[cfg(feature = "glyph")]
#[test]
fn formatter_cli_exposes_independent_script_quote_policies() {
    let project = project();
    let root = project.path();
    let source = "<script setup lang=\"tsx\">\nconst value={\"name\":1,plain:2}\nconst view=<div title=\"world\"/>\n</script>\n";
    let expected = "<script setup lang=\"tsx\">\nconst value = { \"name\": 1, plain: 2 };\nconst view = <div title='world' />;\n</script>\n";
    write(root, "QuotePolicies.vue", source);
    let args = [
        "fmt",
        "--write",
        "QuotePolicies.vue",
        "--no-config",
        "--jsx-single-quote",
        "--quote-props",
        "preserve",
    ];
    assert_success(&run(root, &args));
    assert_eq!(
        fs::read_to_string(root.join("QuotePolicies.vue")).unwrap(),
        expected
    );
    assert_success(&run(root, &args));
    assert_eq!(
        fs::read_to_string(root.join("QuotePolicies.vue")).unwrap(),
        expected
    );
}

#[cfg(feature = "glyph")]
#[test]
fn formatter_cli_exposes_trailing_comma_policy() {
    let project = project();
    let root = project.path();
    let source = "<script setup lang=\"ts\">\nconst value={first:1,second:2,}\nconst result=make(\n  value,\n  true,\n)\n</script>\n";
    let expected = "<script setup lang=\"ts\">\nconst value = { first: 1, second: 2 };\nconst result = make(value, true);\n</script>\n";
    write(root, "TrailingComma.vue", source);
    let args = [
        "fmt",
        "--write",
        "TrailingComma.vue",
        "--no-config",
        "--trailing-comma",
        "none",
    ];
    assert_success(&run(root, &args));
    assert_eq!(
        fs::read_to_string(root.join("TrailingComma.vue")).unwrap(),
        expected
    );
    assert_success(&run(root, &args));
    assert_eq!(
        fs::read_to_string(root.join("TrailingComma.vue")).unwrap(),
        expected
    );
}

#[cfg(feature = "glyph")]
#[test]
fn formatter_cli_exposes_arrow_parentheses_policy() {
    let project = project();
    let root = project.path();
    let source = "<script setup lang=\"ts\">\nconst mapper=(value)=>value+1\n</script>\n";
    let expected = "<script setup lang=\"ts\">\nconst mapper = value => value + 1;\n</script>\n";
    write(root, "ArrowParens.vue", source);
    let args = [
        "fmt",
        "--write",
        "ArrowParens.vue",
        "--no-config",
        "--arrow-parens",
        "avoid",
    ];
    assert_success(&run(root, &args));
    assert_eq!(
        fs::read_to_string(root.join("ArrowParens.vue")).unwrap(),
        expected
    );
    assert_success(&run(root, &args));
    assert_eq!(
        fs::read_to_string(root.join("ArrowParens.vue")).unwrap(),
        expected
    );
}

#[cfg(feature = "glyph")]
#[test]
fn formatter_cli_exposes_bracket_layout_policies() {
    let project = project();
    let root = project.path();
    let source = "<template>\n  <Widget :long-property-name=\"state.currentValue\" other=\"x\" />\n</template>\n<script setup lang=\"ts\">\nconst state={currentValue:1}\n</script>\n";
    let expected = "<script setup lang=\"ts\">\nconst state = {currentValue: 1};\n</script>\n\n<template>\n  <Widget\n    :long-property-name=\"\n      state.currentValue\n    \"\n    other=\"x\" />\n</template>\n";
    write(root, "BracketLayout.vue", source);
    let args = [
        "fmt",
        "--write",
        "BracketLayout.vue",
        "--no-config",
        "--preset",
        "vize",
        "--print-width",
        "40",
        "--sort-attributes=false",
        "--single-attribute-per-line",
        "--bracket-spacing=false",
        "--bracket-same-line",
    ];
    assert_success(&run(root, &args));
    assert_eq!(
        fs::read_to_string(root.join("BracketLayout.vue")).unwrap(),
        expected
    );
    assert_success(&run(root, &args));
    assert_eq!(
        fs::read_to_string(root.join("BracketLayout.vue")).unwrap(),
        expected
    );
}

#[cfg(feature = "glyph")]
#[test]
fn formatter_cli_exposes_sfc_body_indentation_policy() {
    let project = project();
    let root = project.path();
    let source = "<script setup lang=\"ts\">\nconst value=1\n</script>\n<style>\n.card{color:red}\n</style>\n";
    let expected = "<script setup lang=\"ts\">\n  const value = 1;\n</script>\n\n<style>\n  .card {\n    color: red;\n  }\n</style>\n";
    write(root, "IndentedBodies.vue", source);
    let args = [
        "fmt",
        "--write",
        "IndentedBodies.vue",
        "--no-config",
        "--preset",
        "vize",
        "--vue-indent-script-and-style",
    ];
    assert_success(&run(root, &args));
    assert_eq!(
        fs::read_to_string(root.join("IndentedBodies.vue")).unwrap(),
        expected
    );
    assert_success(&run(root, &args));
    assert_eq!(
        fs::read_to_string(root.join("IndentedBodies.vue")).unwrap(),
        expected
    );
}

#[cfg(feature = "glyph")]
#[test]
fn formatter_cli_exposes_attribute_order_with_a_disabled_sort_control() {
    let project = project();
    let root = project.path();
    let source = "<template>\n  <div data-z=\"z\" id=\"root\" data-a=\"a\"></div>\n</template>\n";
    let alphabetical =
        "<template>\n  <div id=\"root\" data-a=\"a\" data-z=\"z\"></div>\n</template>\n";
    let as_written =
        "<template>\n  <div id=\"root\" data-z=\"z\" data-a=\"a\"></div>\n</template>\n";
    let controls: [(&str, &[&str], &str); 3] = [
        (
            "Alphabetical.vue",
            &["--attribute-sort-order", "alphabetical"],
            alphabetical,
        ),
        (
            "AsWritten.vue",
            &["--attribute-sort-order", "as-written"],
            as_written,
        ),
        (
            "SortingDisabled.vue",
            &[
                "--sort-attributes=false",
                "--attribute-sort-order",
                "as-written",
            ],
            source,
        ),
    ];

    for (file, extra, expected) in controls {
        write(root, file, source);
        let mut args = vec!["fmt", "--write", file, "--no-config", "--preset", "vize"];
        args.extend_from_slice(extra);
        assert_success(&run(root, &args));
        assert_eq!(fs::read_to_string(root.join(file)).unwrap(), expected);
        assert_success(&run(root, &args));
        assert_eq!(fs::read_to_string(root.join(file)).unwrap(), expected);
    }
}

#[cfg(feature = "glyph")]
#[test]
fn formatter_cli_exposes_block_order_independently_of_presets() {
    let project = project();
    let root = project.path();
    let source = "<template>\n  <div>{{ value }}</div>\n</template>\n\n<script setup lang=\"ts\">\nconst value=\"ready\"\n</script>\n";
    let authored = "<template>\n  <div>{{ value }}</div>\n</template>\n\n<script setup lang=\"ts\">\nconst value = \"ready\";\n</script>\n";
    let canonical = "<script setup lang=\"ts\">\nconst value = \"ready\";\n</script>\n\n<template>\n  <div>{{ value }}</div>\n</template>\n";
    let controls: [(&str, &[&str], &str); 2] = [
        (
            "AuthoredBlocks.vue",
            &["--preset", "vize", "--sort-blocks=false"],
            authored,
        ),
        (
            "CanonicalBlocks.vue",
            &["--preset", "compact", "--sort-blocks"],
            canonical,
        ),
    ];

    for (file, extra, expected) in controls {
        write(root, file, source);
        let mut args = vec!["fmt", "--write", file, "--no-config"];
        args.extend_from_slice(extra);
        assert_success(&run(root, &args));
        assert_eq!(fs::read_to_string(root.join(file)).unwrap(), expected);
        assert_success(&run(root, &args));
        assert_eq!(fs::read_to_string(root.join(file)).unwrap(), expected);
    }
}

#[cfg(feature = "glyph")]
#[test]
fn formatter_cli_exposes_void_element_closure_independently_of_presets() {
    let project = project();
    let root = project.path();
    let authored = "<template>\n  <section><img src=\"cover.png\"><br><Input></Input></section>\n</template>\n";
    let closed = "<template>\n  <section><img src=\"cover.png\" /><br /><Input></Input></section>\n</template>\n";
    let controls: [(&str, &[&str], &str); 2] = [
        (
            "ClosedVoidElements.vue",
            &["--preset", "vize", "--self-close-void-elements"],
            closed,
        ),
        (
            "AuthoredVoidElements.vue",
            &["--preset", "prettier", "--self-close-void-elements=false"],
            authored,
        ),
    ];

    for (file, extra, expected) in controls {
        write(root, file, authored);
        let mut args = vec!["fmt", "--write", file, "--no-config"];
        args.extend_from_slice(extra);
        assert_success(&run(root, &args));
        assert_eq!(fs::read_to_string(root.join(file)).unwrap(), expected);
        assert_success(&run(root, &args));
        assert_eq!(fs::read_to_string(root.join(file)).unwrap(), expected);
    }
}

#[cfg(feature = "glyph")]
#[test]
fn formatter_cli_exposes_line_ending_policy() {
    let project = project();
    let root = project.path();
    let source = "<script setup lang=\"ts\">\nconst value={answer:42}\n</script>\n";
    let expected = b"<script setup lang=\"ts\">\r\nconst value = { answer: 42 };\r\n</script>\r\n";
    write(root, "LineEndings.vue", source);
    let args = [
        "fmt",
        "--write",
        "LineEndings.vue",
        "--no-config",
        "--end-of-line",
        "crlf",
    ];
    assert_success(&run(root, &args));
    assert_eq!(fs::read(root.join("LineEndings.vue")).unwrap(), expected);
    assert_success(&run(root, &args));
    assert_eq!(fs::read(root.join("LineEndings.vue")).unwrap(), expected);
}

#[cfg(feature = "glyph")]
#[test]
fn package_boundaries_precedence_and_sibling_settings_reach_the_formatter() {
    let workspace = tempfile::tempdir().unwrap();
    let root = workspace.path();
    write(root, "package.json", "{}");
    write(
        root,
        "vize.config.json",
        r#"{"formatter":{"singleQuote":false}}"#,
    );
    for package in ["packages/a", "packages/b"] {
        write(&root.join(package), "package.json", "{}");
        fs::create_dir_all(root.join(package).join("src")).unwrap();
    }
    write(
        &root.join("packages/a"),
        "vite.config.mjs",
        "export default {vue:{formatter:{singleQuote:true}}};",
    );
    write(
        &root.join("packages/b"),
        "vite.config.mjs",
        "export default {vue:{formatter:{singleQuote:false}}};",
    );
    let a = root.join("packages/a/src");
    let b = root.join("packages/b/src");
    assert_eq!(formatted(&a, &[]).as_str(), support::FORMATTED_SINGLE);
    assert_eq!(formatted(&b, &[]).as_str(), support::FORMATTED_DOUBLE);

    // A package with no settings keeps its own defaults instead of inheriting
    // an unrelated workspace config, or its sibling's cached settings.
    write(
        root,
        "vize.config.json",
        r#"{"formatter":{"singleQuote":true}}"#,
    );
    fs::remove_file(root.join("packages/b/vite.config.mjs")).unwrap();
    assert_eq!(formatted(&b, &[]).as_str(), support::FORMATTED_DOUBLE);

    // A retired same-directory config makes automatic discovery fail closed so
    // the user can migrate it instead of silently losing its settings.
    write(
        &root.join("packages/a"),
        "vize.config.json",
        r#"{"formatter":{"singleQuote":false}}"#,
    );
    let rejected = run(&a, &["fmt", "Quotes.vue"]);
    let expected = vize_shared_lib::cstr!(
        "Invalid formatter configuration: {}\n",
        support::LEGACY_CONFIG_ERROR
    );
    assert_eq!(
        (
            rejected.status.code(),
            rejected.stdout.as_slice(),
            rejected.stderr.as_slice()
        ),
        (Some(2), b"".as_slice(), expected.as_bytes()),
        "{rejected:?}"
    );
    let rejected = run(
        &a,
        &["fmt", "Quotes.vue", "--config", "../vize.config.json"],
    );
    let expected = vize_shared_lib::cstr!(
        "Invalid formatter configuration: failed to parse ../vize.config.json: {}\n",
        support::LEGACY_CONFIG_ERROR
    );
    assert_eq!(
        (
            rejected.status.code(),
            rejected.stdout.as_slice(),
            rejected.stderr.as_slice()
        ),
        (Some(2), b"".as_slice(), expected.as_bytes()),
        "{rejected:?}"
    );
    write(
        &root.join("packages/a"),
        "manual.json",
        r#"{"vue":{"formatter":{"singleQuote":true}}}"#,
    );
    assert_eq!(
        formatted(&a, &["--config", "../manual.json"]).as_str(),
        support::FORMATTED_SINGLE
    );
    assert_eq!(
        formatted(&a, &["--no-config"]).as_str(),
        support::FORMATTED_DOUBLE
    );
}
