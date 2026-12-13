//! #14793: A custom native event uses the listener declared in Vue HTMLAttributes.

use super::{resolve_test_tsgo_binary, snapshot_project_diagnostics};

#[test]
fn dom_custom_listener() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let project = super::real_vue::create_project_case(
        "dom-custom-listener-14793",
        &[
            (
                "src/App.vue",
                include_str!(
                    "../../../../../../../tests/_fixtures/differential/typechecker/dom-custom-listener-14793/App.vue.txt"
                ),
            ),
            (
                "src/global.d.ts",
                include_str!(
                    "../../../../../../../tests/_fixtures/differential/typechecker/dom-custom-listener-14793/global.d.ts.txt"
                ),
            ),
        ],
    );
    let result = snapshot_project_diagnostics(&project);
    let _ = std::fs::remove_dir_all(project);
    assert_eq!(result, Some(Vec::new()));
}

#[test]
fn undeclared_native_listener_without_vue_still_requires_event() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    super::super::with_workspace_node_modules_override(Some("__none__"), || {
        let project = super::super::create_project_case_without_node_modules(
            "dom-custom-listener-no-vue-14793",
            &[(
                "src/App.vue",
                include_str!(
                    "../../../../../../../tests/_fixtures/differential/typechecker/dom-custom-listener-14793/App.vue.txt"
                ),
            )],
        );
        let diagnostics = snapshot_project_diagnostics(&project).unwrap();
        let _ = std::fs::remove_dir_all(project);
        let codes: Vec<_> = diagnostics
            .iter()
            .map(|(file, code, _)| (file.as_str(), *code))
            .collect();
        assert_eq!(codes, [("src/App.vue", Some(2345))]);
    });
}

#[test]
fn union_listener_accepts_each_declared_handler_but_rejects_other_payloads() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let project = super::real_vue::create_project_case(
        "dom-custom-listener-union-14793",
        &[
            (
                "src/global.d.ts",
                r#"import 'vue'
declare module '@vue/runtime-dom' {
  interface HTMLAttributes {
    onPanelChange?: ((event: CustomEvent<boolean>) => void) | ((event: CustomEvent<number>) => void)
  }
}"#,
            ),
            (
                "src/App.vue",
                r#"<script setup lang="ts">
function flag(e: CustomEvent<boolean>) { void e.detail }
function count(e: CustomEvent<number>) { void e.detail }
function text(e: CustomEvent<string>) { void e.detail }
</script>
<template>
  <div @panel-change="flag" />
  <div @panel-change="count" />
  <div @panel-change="text" />
</template>"#,
            ),
        ],
    );
    let diagnostics = snapshot_project_diagnostics(&project).unwrap();
    let _ = std::fs::remove_dir_all(project);
    let errors: Vec<_> = diagnostics
        .iter()
        .map(|(file, code, message)| (file.as_str(), *code, message.split(':').next()))
        .collect();
    assert_eq!(errors, [("src/App.vue", Some(2345), Some("9"))]);
}
