#![cfg(test)]
use std::path::{Path, PathBuf};
use std::process::{Command, Output};

use serde_json::json;
use vize_shared_lib::{String as CompactString, cstr};

const TSGO_ENV: &str = "VIZE_TEST_CONTENT_MAPPER_TSGO";
const JAVASCRIPT_TSC_ENV: &str = "VIZE_TEST_CONTENT_MAPPER_JAVASCRIPT_TSC";
const VUE_ENV: &str = "VIZE_TEST_CONTENT_MAPPER_VUE";

mod authored_prop_types;
#[cfg(unix)]
mod callback_ref_lazy_globals;
mod class_prop_constructor;
mod commented_vif_11378;
mod component_function_ref_contract;
mod component_listener_narrowing_11730;
mod component_v_for_source;
mod const_enum_import;
mod contextual_prop_anchors;
mod custom_properties_lazy_14325;
mod declared_slot_name;
mod directive_tables;
mod dynamic_component_event_names;
mod dynamic_template_refs;
mod expect_element_coverage_11486;
mod expect_owner_shapes;
mod expect_unpacketed_owners_6258;
mod fallthrough_value_12458;
mod generic_component_cast_11966;
mod generic_constructor_slots;
mod generic_slot_props_13239;
mod global_component_listener_11373;
mod global_components;
mod imported_ref_slots;
mod incomplete_tags;
mod inference_copy_bodies_11451_11452;
mod javascript_check_js;
mod jsx_javascript_modes;
mod kebab_global_component_ref_13237;
mod let_anchor_assignment;
mod library_generic_fallthrough_13021;
mod listener_anchor_11657;
mod long_prop_kebab_case;
mod memo_expression;
mod module_default_export;
mod nav_index_signature_access_12531;
mod nested_callback_11361;
mod nested_function_guard_11853;
mod npm_runtime_props_13238;
mod nuxt_manifest_template_ref_13093;
mod optional_prop_spacing;
mod options_api_diagnostics;
mod options_array_native_root_13113;
mod packaged_generic_data_attrs;
mod project_contracts;
mod project_declarations;
mod projection_modes;
mod props_binding;
mod pug_escaped_attribute_values_13295;
mod pug_prop_expression_duplicates_13284;
mod pug_refusal;
mod quoted_generic_parameters;
mod recovered_attribute_boundary_11731;
mod registered_components_13111;
mod relative_sibling_slots;
mod replayed_pattern_duplicates;
mod reported_dynamic_targets;
mod reported_expression_duplicates_11374;
mod reported_generic_components;
mod reported_library_components;
mod reported_model_events_11390_11391;
mod reported_model_props_11359;
mod runtime_null_prop;
mod runtime_null_use;
mod runtime_required_wrappers;
mod script_syntax_isolation;
mod semantic_compile_errors_12522;
mod setup_local_public_types;
mod setup_verbatim_lines_12481;
mod sfc_failure_isolation;
mod shared_helper_scope;
mod shipped_declarations_12968;
mod slot_outlet_required_props;
mod solution_tsconfig_imported_props;
mod strict_attrs_merge_props;
mod support;
mod surplus_defaults;
mod tanstack_cell_context_slots;
mod template_authored_bindings_13087;
mod template_callback_event_navigation;
mod template_expression_syntax;
mod template_model_props;
mod template_ref_inference_scope;
mod tsx_inline_union_spread;
mod tsx_prop_values_overlapping_unions;
mod tsx_required_spread_keys;
mod tsx_script_syntax;
mod tsx_union_props_spread;
mod type_only_import_use;
mod typed_context_undefined;
mod undeclared_component_listener;
mod unicode_prop_bindings;
mod union_props_instance;
mod unknown_options_10218;
mod vfor_const_listener_narrowing_11973;
mod vue27_dialect;
mod vue_javascript_modes;
mod with_defaults_undefined_13179;
mod workspace_runtime_props_13110;

use support::{
    assert_success, check_project, copy_fixture, emitted_vue_declaration, install_mapper_manifest,
    install_vue_package, output_text, run_tsgo, workspace_root,
};

#[test]
fn standard_tsgo_reports_each_component_prop_problem_once() {
    let Some(tsgo) = std::env::var_os(TSGO_ENV).map(PathBuf::from) else {
        eprintln!("skipping exact Content Mapper conformance: {TSGO_ENV} is not set");
        return;
    };
    assert!(
        tsgo.is_file(),
        "{TSGO_ENV} is not a file: {}",
        tsgo.display()
    );

    let fixture = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests/fixtures/content_mapper_diagnostic_parity");
    let contract: serde_json::Value = serde_json::from_str(include_str!(
        "fixtures/content_mapper_diagnostic_parity/expectations.json"
    ))
    .unwrap();
    assert_eq!(contract["issue"], 10187);
    assert_eq!(
        contract["typescriptSourceRevision"],
        "d6c4afddb2c55f4a9dea7b59293a99a8fdea1799"
    );

    let cases_root = workspace_root().join("target/vize-tests/tests");
    std::fs::create_dir_all(&cases_root).unwrap();
    let project = tempfile::Builder::new()
        .prefix("content-mapper-diagnostic-parity-")
        .tempdir_in(cases_root)
        .unwrap();
    copy_fixture(&fixture, project.path());
    install_mapper_manifest(project.path());
    install_vue_package(project.path());

    let output = check_project(&tsgo, project.path(), "tsconfig.json");
    assert!(!output.status.success(), "fixture unexpectedly passed");
    let stdout = std::str::from_utf8(&output.stdout).unwrap();
    let diagnostic_lines = stdout
        .lines()
        .filter(|line| line.contains(": error TS"))
        .collect::<Vec<_>>();
    let diagnostics = contract["diagnostics"].as_array().unwrap();
    let expected_count = diagnostics
        .iter()
        .map(|diagnostic| diagnostic["count"].as_u64().unwrap() as usize)
        .sum::<usize>();
    assert_eq!(
        diagnostic_lines.len(),
        expected_count,
        "{}",
        output_text(&output)
    );

    for diagnostic in diagnostics {
        let line = diagnostic["line"].as_u64().unwrap();
        let column = diagnostic["column"].as_u64().unwrap();
        let code = diagnostic["code"].as_u64().unwrap();
        let count = diagnostic["count"].as_u64().unwrap() as usize;
        let needle = cstr!("src/App.vue({},{}): error TS{}:", line, column, code);
        assert_eq!(stdout.matches(needle.as_str()).count(), count, "{stdout}");
    }
    for diagnostic in contract["forbiddenPositions"].as_array().unwrap() {
        let needle = cstr!(
            "src/App.vue({},{}): error TS{}:",
            diagnostic["line"].as_u64().unwrap(),
            diagnostic["column"].as_u64().unwrap(),
            diagnostic["code"].as_u64().unwrap()
        );
        assert!(!stdout.contains(needle.as_str()), "{stdout}");
    }
    for term in contract["forbiddenMessageTerms"].as_array().unwrap() {
        assert!(!stdout.contains(term.as_str().unwrap()), "{stdout}");
    }
    assert!(stdout.contains("Property 'count' is missing"), "{stdout}");
}

#[test]
fn standard_tsgo_contextually_types_multiline_callback_prop() {
    let Some(tsgo) = std::env::var_os(TSGO_ENV).map(PathBuf::from) else {
        eprintln!("skipping exact Content Mapper conformance: {TSGO_ENV} is not set");
        return;
    };
    assert!(
        tsgo.is_file(),
        "{TSGO_ENV} is not a file: {}",
        tsgo.display()
    );

    let fixture = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests/fixtures/content_mapper_multiline_callback");
    let contract: serde_json::Value = serde_json::from_str(include_str!(
        "fixtures/content_mapper_multiline_callback/expectations.json"
    ))
    .unwrap();
    assert_eq!(contract["issue"], 10191);
    assert_eq!(
        contract["typescriptSourceRevision"],
        "d6c4afddb2c55f4a9dea7b59293a99a8fdea1799"
    );
    assert_eq!(contract["expectedDiagnostics"], json!([]));

    let cases_root = workspace_root().join("target/vize-tests/tests");
    std::fs::create_dir_all(&cases_root).unwrap();
    let project = tempfile::Builder::new()
        .prefix("content-mapper-multiline-callback-")
        .tempdir_in(cases_root)
        .unwrap();
    copy_fixture(&fixture, project.path());
    install_mapper_manifest(project.path());
    install_vue_package(project.path());

    let output = check_project(&tsgo, project.path(), "tsconfig.json");
    assert_success(&output);
    assert!(output.stdout.is_empty(), "{}", output_text(&output));
}

#[test]
fn standard_tsgo_resolves_setup_value_in_define_slots_type() {
    let Some(tsgo) = std::env::var_os(TSGO_ENV).map(PathBuf::from) else {
        eprintln!("skipping exact Content Mapper conformance: {TSGO_ENV} is not set");
        return;
    };
    assert!(
        tsgo.is_file(),
        "{TSGO_ENV} is not a file: {}",
        tsgo.display()
    );

    let fixture = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests/fixtures/content_mapper_define_slots_typeof");
    let contract: serde_json::Value = serde_json::from_str(include_str!(
        "fixtures/content_mapper_define_slots_typeof/expectations.json"
    ))
    .unwrap();
    assert_eq!(contract["issue"], 10197);
    assert_eq!(
        contract["typescriptSourceRevision"],
        "d6c4afddb2c55f4a9dea7b59293a99a8fdea1799"
    );
    assert_eq!(contract["expectedDiagnostics"], json!([]));

    let cases_root = workspace_root().join("target/vize-tests/tests");
    std::fs::create_dir_all(&cases_root).unwrap();
    let project = tempfile::Builder::new()
        .prefix("content-mapper-define-slots-typeof-")
        .tempdir_in(cases_root)
        .unwrap();
    copy_fixture(&fixture, project.path());
    install_mapper_manifest(project.path());
    install_vue_package(project.path());

    let output = check_project(&tsgo, project.path(), "tsconfig.json");
    assert_success(&output);
    assert!(output.stdout.is_empty(), "{}", output_text(&output));
}

#[test]
fn standard_tsgo_reuses_nested_v_for_branch_guard() {
    let Some(tsgo) = std::env::var_os(TSGO_ENV).map(PathBuf::from) else {
        eprintln!("skipping exact Content Mapper conformance: {TSGO_ENV} is not set");
        return;
    };
    assert!(
        tsgo.is_file(),
        "{TSGO_ENV} is not a file: {}",
        tsgo.display()
    );

    let fixture = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests/fixtures/content_mapper_nested_vfor_guard");
    let contract: serde_json::Value = serde_json::from_str(include_str!(
        "fixtures/content_mapper_nested_vfor_guard/expectations.json"
    ))
    .unwrap();
    assert_eq!(contract["issue"], 10216);
    assert_eq!(
        contract["typescriptSourceRevision"],
        "d6c4afddb2c55f4a9dea7b59293a99a8fdea1799"
    );
    assert_eq!(contract["expectedDiagnostics"], json!([]));

    let cases_root = workspace_root().join("target/vize-tests/tests");
    std::fs::create_dir_all(&cases_root).unwrap();
    let project = tempfile::Builder::new()
        .prefix("content-mapper-nested-vfor-guard-")
        .tempdir_in(cases_root)
        .unwrap();
    copy_fixture(&fixture, project.path());
    install_mapper_manifest(project.path());
    install_vue_package(project.path());

    let output = check_project(&tsgo, project.path(), "tsconfig.json");
    assert_success(&output);
    assert!(output.stdout.is_empty(), "{}", output_text(&output));
}

#[test]
fn standard_tsgo_keeps_musea_art_in_the_pinned_project_contract() {
    let Some(tsgo) = std::env::var_os(TSGO_ENV).map(PathBuf::from) else {
        eprintln!("skipping exact Content Mapper conformance: {TSGO_ENV} is not set");
        return;
    };
    let fixture_root = workspace_root()
        .join("tests/_fixtures/differential/typechecker/art-variant-implicit-component-9854");
    let fixture: serde_json::Value =
        serde_json::from_slice(&std::fs::read(fixture_root.join("cases.json")).unwrap()).unwrap();
    assert_eq!(
        fixture["sourceRevision"],
        "f07065df35d25bc76f355e5f106c80dbefa922b5"
    );
    let case = &fixture["cases"][0];
    assert_eq!(case["id"], "implicit-and-explicit-props");

    let cases_root = workspace_root().join("target/vize-tests/tests");
    std::fs::create_dir_all(&cases_root).unwrap();
    let project = tempfile::Builder::new()
        .prefix("content-mapper-musea-art-")
        .tempdir_in(cases_root)
        .unwrap();
    install_mapper_manifest(project.path());
    install_vue_package(project.path());
    for input in case["inputs"].as_array().unwrap() {
        let target = project.path().join(input["file"].as_str().unwrap());
        std::fs::create_dir_all(target.parent().unwrap()).unwrap();
        std::fs::copy(fixture_root.join(input["source"].as_str().unwrap()), target).unwrap();
    }
    let config = project.path().join("tsconfig.json");
    let mut config_value: serde_json::Value =
        serde_json::from_slice(&std::fs::read(&config).unwrap()).unwrap();
    config_value["contentMappers"] = json!([{ "package": "vize", "extensions": [".vue"] }]);
    std::fs::write(&config, serde_json::to_vec_pretty(&config_value).unwrap()).unwrap();

    let output = check_project(&tsgo, project.path(), "tsconfig.json");
    assert_eq!(output.status.code(), Some(2), "{}", output_text(&output));
    assert_eq!(output.stderr, b"", "{}", output_text(&output));
    let stdout = std::str::from_utf8(&output.stdout).unwrap();
    assert!(!stdout.contains("TS2304"), "{stdout}");
    // Pin the semantic diagnostic set independently of byte-identical reporter duplicates.
    let unique_diagnostics = |code: &str| {
        stdout
            .lines()
            .filter(|line| line.contains("error TS") && line.contains(code))
            .collect::<std::collections::BTreeSet<_>>()
            .len()
    };
    assert_eq!(unique_diagnostics("TS2322"), 2, "{stdout}");
    assert_eq!(unique_diagnostics("TS2345"), 2, "{stdout}");
    for diagnostic in case["diagnostics"].as_array().unwrap() {
        let file = diagnostic["file"].as_str().unwrap();
        let line = diagnostic["line"].as_u64().unwrap();
        let column = diagnostic["column"].as_u64().unwrap();
        let code = diagnostic["code"].as_u64().unwrap();
        let needle = cstr!("{file}({line},{column}): error TS{code}:");
        assert!(
            stdout
                .lines()
                .any(|output| output.starts_with(needle.as_str())),
            "missing authored diagnostic {needle}:\n{stdout}"
        );
    }

    for name in ["MyCard.art.vue", "MyCardExplicit.art.vue"] {
        let path = project.path().join("src").join(name);
        let source = std::fs::read_to_string(&path).unwrap();
        let valid = source
            .replace(r#":title="123""#, r#"title="hello""#)
            .replace(
                "<MyCard elevated />",
                r#"<MyCard title="hello" elevated />"#,
            );
        std::fs::write(path, valid).unwrap();
    }
    assert_success(&check_project(&tsgo, project.path(), "tsconfig.json"));
}

#[test]
fn standard_tsgo_keeps_filename_component_exports_out_of_setup_globals() {
    let Some(tsgo) = std::env::var_os(TSGO_ENV).map(PathBuf::from) else {
        eprintln!("skipping exact Content Mapper conformance: {TSGO_ENV} is not set");
        return;
    };
    assert!(
        tsgo.is_file(),
        "{TSGO_ENV} is not a file: {}",
        tsgo.display()
    );

    let fixture =
        Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/content_mapper_project");
    let cases_root = workspace_root().join("target/vize-tests/tests");
    std::fs::create_dir_all(&cases_root).unwrap();
    let project = tempfile::Builder::new()
        .prefix("content-mapper-filename-globals-")
        .tempdir_in(cases_root)
        .unwrap();
    copy_fixture(&fixture, project.path());
    install_mapper_manifest(project.path());
    install_vue_package(project.path());

    let output = check_project(&tsgo, project.path(), "tsconfig.filename-globals.json");
    assert_eq!(output.status.code(), Some(0), "{}", output_text(&output));
    assert_eq!(output.stdout, b"", "{}", output_text(&output));
    assert_eq!(output.stderr, b"", "{}", output_text(&output));
}

#[test]
fn standard_tsgo_checks_vue_project_and_emits_consumable_declarations() {
    project_declarations::check_project_and_declarations();
}

mod shared_helpers_performance;
