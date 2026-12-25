use vize_shared_lib::cstr;

use super::ServerState;

#[test]
fn lsp_corsa_request_bound_uses_workspace_config() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(
        dir.path().join("vite.config.mjs"),
        r#"export default { vue: {"typeChecker":{"lspRequestTimeoutMs":90000}} };"#,
    )
    .unwrap();
    let state = ServerState::new();
    assert_eq!(state.lsp_request_timeout_ms(), 60_000);
    state.load_lsp_config(dir.path());
    assert_eq!(state.lsp_request_timeout_ms(), 90_000);
    assert_eq!(
        state.get_type_checker_config(),
        vize_shared_lib::config::TypeCheckerConfig::default()
    );
    std::fs::write(
        dir.path().join("vite.config.mjs"),
        "export default { vue: {} };",
    )
    .unwrap();
    state.load_lsp_config(dir.path());
    assert_eq!(state.lsp_request_timeout_ms(), 60_000);
}

#[test]
fn lsp_corsa_request_bounds_are_independent_per_server() {
    let first_dir = tempfile::tempdir().unwrap();
    let second_dir = tempfile::tempdir().unwrap();
    std::fs::write(
        first_dir.path().join("vite.config.mjs"),
        r#"export default { vue: {"typeChecker":{"lspRequestTimeoutMs":90000}} };"#,
    )
    .unwrap();
    std::fs::write(
        second_dir.path().join("vite.config.mjs"),
        r#"export default { vue: {"typeChecker":{"lspRequestTimeoutMs":120000}} };"#,
    )
    .unwrap();

    let first = ServerState::new();
    let second = ServerState::new();
    first.load_lsp_config(first_dir.path());
    second.load_lsp_config(second_dir.path());
    assert_eq!(first.lsp_request_timeout_ms(), 90_000);
    assert_eq!(second.lsp_request_timeout_ms(), 120_000);

    std::fs::write(
        first_dir.path().join("vite.config.mjs"),
        "export default { vue: {} };",
    )
    .unwrap();
    first.load_lsp_config(first_dir.path());
    assert_eq!(first.lsp_request_timeout_ms(), 60_000);
    assert_eq!(second.lsp_request_timeout_ms(), 120_000);
}

#[test]
fn lsp_config_uses_one_evaluation_for_type_checker_and_timeout() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join("eval-count.txt"), "0").unwrap();
    std::fs::write(
        dir.path().join("vite.config.mjs"),
        r#"
import { readFileSync, writeFileSync } from 'node:fs';
const counter = new URL('./eval-count.txt', import.meta.url);
export default () => {
  const count = Number(readFileSync(counter, 'utf8')) + 1;
  writeFileSync(counter, String(count));
  return { vue: { typeChecker: { strict: count === 1, lspRequestTimeoutMs: count === 1 ? 90000 : 120000 } } };
};
"#,
    )
    .unwrap();

    for load in [
        ServerState::load_workspace_config,
        ServerState::load_lsp_config,
    ] {
        std::fs::write(dir.path().join("eval-count.txt"), "0").unwrap();
        let state = ServerState::new();
        load(&state, dir.path());
        assert!(state.get_type_checker_config().strict);
        assert_eq!(state.lsp_request_timeout_ms(), 90_000);
        assert_eq!(
            std::fs::read_to_string(dir.path().join("eval-count.txt")).unwrap(),
            "1"
        );
    }
}

#[test]
fn patterned_template_opt_in_is_reloaded_by_both_config_loaders() {
    let dir = tempfile::tempdir().unwrap();
    for load in [
        ServerState::load_workspace_config,
        ServerState::load_lsp_config,
    ] {
        let state = ServerState::new();
        assert!(!state.patterned_template_enabled());
        for (config, expected) in [
            (r#"{"experimentals":{"patternedTemplate":true}}"#, true),
            (r#"{"experimentals":{"patternedTemplate":false}}"#, false),
            (r#"{"experimentals":{"patternedTemplate":{}}}"#, true),
            ("{}", false),
        ] {
            std::fs::write(
                dir.path().join("vite.config.mjs"),
                vize_shared_lib::cstr!("export default {{ vue: {} }};", config).as_bytes(),
            )
            .unwrap();
            load(&state, dir.path());
            assert_eq!(state.patterned_template_enabled(), expected);
        }
    }
}

#[test]
fn language_server_legacy_vue2_reaches_logged_lsp_feature_payload() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join("tsconfig.vize.json"), "{}").unwrap();
    std::fs::write(
        dir.path().join("vite.config.mjs"),
        r#"export default { vue: {
          "languageServer": {
            "enabled": true,
            "lint": true,
            "typecheck": true,
            "editor": true,
            "legacyVue2": true,
            "formatting": true
          },
          "typeChecker": {
            "optionsApi": true,
            "tsconfig": "tsconfig.vize.json"
          }
        } };"#,
    )
    .unwrap();

    let state = ServerState::new();
    state.load_workspace_config(dir.path());

    let features = state.lsp_features();
    assert!(
        features.legacy_vue2,
        "languageServer.legacyVue2 must be stored in runtime LSP features"
    );
    assert!(
        features.options_api,
        "typeChecker.optionsApi should be reflected in logged runtime LSP features"
    );
    assert!(state.legacy_vue2_enabled());
    assert_eq!(
        state.type_checker_vue_version(),
        vize_shared_lib::config::VueVersion::V3
    );
    assert!(state.options_api_enabled());

    let logged_payload = cstr!("{features:?}");
    assert!(logged_payload.contains("legacy_vue2: true"));
    assert!(logged_payload.contains("options_api: true"));
}

#[test]
fn disabled_language_server_clears_logged_legacy_vue2_feature() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(
        dir.path().join("vite.config.mjs"),
        r#"export default { vue: {
          "languageServer": {
            "enabled": false,
            "legacyVue2": true
          }
        } };"#,
    )
    .unwrap();

    let state = ServerState::new();
    state.load_workspace_config(dir.path());

    let features = state.lsp_features();
    assert!(
        !features.legacy_vue2,
        "languageServer.enabled: false should disable LSP compatibility flags too"
    );
    assert!(
        !features.options_api,
        "disabled LSP feature config should not log implied Options API support"
    );

    let logged_payload = cstr!("{features:?}");
    assert!(logged_payload.contains("legacy_vue2: false"));
    assert!(logged_payload.contains("options_api: false"));
}

#[cfg(feature = "native")]
#[test]
fn both_config_loaders_preserve_exact_template_globals() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(
        dir.path().join("vite.config.mjs"),
        r#"export default { vue: {
          "globalTypes": {
            "currentRoute": {
              "type": "{ path: string }",
              "defaultValue": "{ path: '/' }"
            },
            "toThousandFilter": "(value: number) => string"
          }
        } };"#,
    )
    .unwrap();

    for load_workspace in [true, false] {
        let state = ServerState::new();
        if load_workspace {
            state.load_workspace_config(dir.path());
        } else {
            state.load_lsp_config(dir.path());
        }

        let globals = state
            .virtual_ts_options()
            .template_globals
            .into_iter()
            .map(|global| (global.name, global.type_annotation, global.default_value))
            .collect::<Vec<_>>();
        assert_eq!(
            globals,
            vec![
                (
                    "currentRoute".into(),
                    "{ path: string }".into(),
                    "{ path: '/' }".into(),
                ),
                (
                    "toThousandFilter".into(),
                    "(value: number) => string".into(),
                    "{} as any".into(),
                ),
            ],
            "load_workspace={load_workspace}",
        );
    }
}

#[test]
fn vue_version_2_7_alone_enables_legacy_lowering() {
    // `vize check` honors `vue.version: "2.7"` without `typeChecker.legacyVue2`;
    // the LSP must derive legacy template lowering from the same key or it
    // publishes TS2304/TS2552 on pristine slot-scope/filter files that the CLI
    // accepts under the identical config (#3297).
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(
        dir.path().join("vite.config.mjs"),
        r#"export default { vue: { "version":"2.7" } };"#,
    )
    .unwrap();

    let state = ServerState::new();
    state.load_workspace_config(dir.path());

    assert!(state.legacy_vue2_enabled());
    assert_eq!(
        state.type_checker_vue_version(),
        vize_shared_lib::config::VueVersion::V2_7
    );
    assert!(
        state.options_api_enabled(),
        "legacy mode implies Options API"
    );
}

#[test]
fn compiler_compatibility_vue_version_2_alone_enables_legacy_lowering() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(
        dir.path().join("vite.config.mjs"),
        r#"export default { vue: { "compiler": { "compatibility": { "vueVersion": "2" } } } };"#,
    )
    .unwrap();

    let state = ServerState::new();
    state.load_workspace_config(dir.path());

    assert!(state.legacy_vue2_enabled());
    assert_eq!(
        state.type_checker_vue_version(),
        vize_shared_lib::config::VueVersion::V2
    );
}

#[test]
fn vue_version_3_keeps_legacy_lowering_disabled() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(
        dir.path().join("vite.config.mjs"),
        r#"export default { vue: { "version":"3" } };"#,
    )
    .unwrap();

    let state = ServerState::new();
    state.load_workspace_config(dir.path());

    assert!(!state.legacy_vue2_enabled());
    assert_eq!(
        state.type_checker_vue_version(),
        vize_shared_lib::config::VueVersion::V3
    );
}

#[cfg(feature = "native")]
#[test]
fn diagnostic_progress_threshold_is_configurable_without_disabling_features() {
    let state = ServerState::new();
    state.apply_lsp_initialization_options(Some(
        &serde_json::json!({"typecheckTimeoutMs":180_000,"typecheck":true}),
    ));
    assert_eq!(
        state
            .native_diagnostic_timeout_ms
            .load(std::sync::atomic::Ordering::SeqCst),
        180_000
    );
    assert!(state.is_lsp_typecheck_enabled());
    for millis in [0, u64::MAX] {
        state.apply_lsp_initialization_options(Some(
            &serde_json::json!({"typecheckTimeoutMs":millis}),
        ));
        assert_eq!(
            state
                .native_diagnostic_timeout_ms
                .load(std::sync::atomic::Ordering::SeqCst),
            180_000
        );
    }
}
