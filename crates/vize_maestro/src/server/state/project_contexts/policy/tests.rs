use super::*;
use crate::server::state::project_contexts::{Arc, Url};

fn fixture() -> (tempfile::TempDir, Arc<ServerState>, std::path::PathBuf, Url) {
    let fixture = crate::test_support::tempdir().unwrap();
    let root = fixture.path();
    let leaf = root.join("packages/app");
    std::fs::create_dir_all(leaf.join("src")).unwrap();
    std::fs::write(root.join("package.json"), r#"{"private":true}"#).unwrap();
    std::fs::write(
        root.join("tsconfig.json"),
        r#"{"compilerOptions":{"strict":true},"include":["packages/**/*"]}"#,
    )
    .unwrap();
    std::fs::write(
        leaf.join("tsconfig.json"),
        r#"{"extends":"../../tsconfig.json","include":["src/**/*.vue"]}"#,
    )
    .unwrap();
    let source = leaf.join("src/Widget.vue");
    std::fs::write(&source, "<template><div /></template>").unwrap();
    let state = Arc::new(ServerState::new());
    state.set_workspace_root(root.to_path_buf());
    state.set_workspace_folders(vec![root.to_path_buf()]);
    let uri = Url::from_file_path(source).unwrap();
    (fixture, state, leaf, uri)
}

#[test]
fn nested_tsconfig_uses_workspace_policy_and_keeps_its_checker_boundary() {
    let (fixture, state, leaf, uri) = fixture();
    let root = fixture.path();
    std::fs::write(
        root.join("vite.config.mjs"),
        "export default {vue:{linter:{preset:'all'}}}",
    )
    .unwrap();
    state.load_workspace_config(root);
    let context = state.document_project_state(&uri).unwrap();
    assert_eq!(context.get_linter_config().preset.as_deref(), Some("all"));
    assert_eq!(context.get_workspace_root(), Some(leaf.clone()));
    assert_eq!(
        context.project_contexts.key.read().as_ref().unwrap().root,
        leaf
    );
    assert_eq!(
        context.project_contexts.boundary.read().as_deref(),
        Some(leaf.as_path())
    );
    assert_eq!(
        context.native_checker_settings().2.root(),
        Some(leaf.as_path())
    );
    let expected = vize_canon::CompilerConfigurationSnapshot::capture(
        &leaf,
        Some(&leaf.join("tsconfig.json")),
    )
    .unwrap();
    assert!(
        context
            .project_contexts
            .compiler_configuration
            .read()
            .as_ref()
            .unwrap()
            .same_authority(&expected)
    );
    assert_eq!(
        context.native_checker_settings().2.tsconfig(),
        Some(leaf.join("tsconfig.json").as_path())
    );
}

#[test]
fn unconfigured_packages_and_separate_workspace_folders_do_not_adopt_parent_policy() {
    let (fixture, state, leaf, uri) = fixture();
    std::fs::write(
        fixture.path().join("vite.config.mjs"),
        "export default {vue:{linter:{preset:'all'}}}",
    )
    .unwrap();
    std::fs::write(leaf.join("package.json"), "{}").unwrap();
    state.load_workspace_config(fixture.path());
    let context = state.document_project_state(&uri).unwrap();
    assert_ne!(context.get_linter_config().preset.as_deref(), Some("all"));
    std::fs::remove_file(leaf.join("package.json")).unwrap();
    let isolated = Arc::new(ServerState::new());
    isolated.set_workspace_root(leaf.clone());
    isolated.set_workspace_folders(vec![leaf.clone()]);
    let loaded = isolated.load_observed_context_config(&leaf);
    assert_eq!(loaded.loaded.source_path, None);
    assert_eq!(loaded.loaded.linter.preset, None);
}

#[test]
fn missing_parent_config_and_package_markers_are_observed_before_selection() {
    let (fixture, state, leaf, _) = fixture();
    let observed = state.load_observed_context_config(&leaf);
    let paths = observed.before.paths();
    for path in [
        fixture.path().join("vite.config.mjs"),
        leaf.join("package.json"),
        leaf.join("vite.config.ts"),
    ] {
        assert!(paths.contains(&path));
        assert!(observed.loaded.watch_dependencies.contains(&path));
    }
    assert_eq!(observed.loaded.source_path, None);
}

#[test]
fn entry_globs_keep_the_inherited_vite_root_as_their_base() {
    let (fixture, state, _, uri) = fixture();
    std::fs::write(fixture.path().join("vite.config.mjs"), "export default {vue:{linter:{preset:'incremental'},entries:[{files:['packages/app/src/*.vue'],linter:{rules:{'vue/no-v-html':'error'}}}]}}").unwrap();
    state.load_workspace_config(fixture.path());
    let context = state.document_project_state(&uri).unwrap();
    let (linter, _, _) = context.linter_settings_for_uri(&uri).unwrap();
    assert_eq!(
        linter.rules.get("vue/no-v-html"),
        Some(&vize_l0::config::LintRuleSeverity::Error)
    );
}

#[test]
fn parent_policy_creation_reload_and_deletion_replace_only_policy_and_keep_the_type_owner() {
    use tower_lsp::lsp_types::{FileChangeType, FileEvent};
    let (fixture, state, leaf, uri) = fixture();
    state.load_workspace_config(fixture.path());
    let original = state.document_project_state(&uri).unwrap();
    let defaults = original.get_linter_config().preset;
    let path = fixture.path().join("vite.config.mjs");
    let event = |typ| FileEvent {
        uri: Url::from_file_path(&path).unwrap(),
        typ,
    };
    std::fs::write(&path, "export default {vue:{linter:{preset:'all'}}}").unwrap();
    state.observe_project_config_events(&[event(FileChangeType::CREATED)]);
    let all = state.document_project_state(&uri).unwrap();
    assert_eq!(all.get_linter_config().preset.as_deref(), Some("all"));
    assert!(!Arc::ptr_eq(&original, &all));
    std::fs::write(&path, "export default {vue:{linter:{preset:'essential'}}}").unwrap();
    state.observe_project_config_events(&[event(FileChangeType::CHANGED)]);
    let essential = state.document_project_state(&uri).unwrap();
    assert_eq!(
        essential.get_linter_config().preset.as_deref(),
        Some("essential")
    );
    assert!(!Arc::ptr_eq(&all, &essential));
    assert_eq!(
        essential.native_checker_settings().2.root(),
        Some(leaf.as_path())
    );
    assert_eq!(
        essential.native_checker_settings().2.tsconfig(),
        Some(leaf.join("tsconfig.json").as_path())
    );
    std::fs::remove_file(&path).unwrap();
    state.observe_project_config_events(&[event(FileChangeType::DELETED)]);
    let cleared = state.document_project_state(&uri).unwrap();
    assert_eq!(cleared.get_linter_config().preset, defaults);
    assert_eq!(
        cleared.project_contexts.key.read().as_ref().unwrap().root,
        leaf
    );
}

#[test]
fn malformed_parent_policy_retains_the_childs_last_good_configuration_and_repairs() {
    use tower_lsp::lsp_types::{FileChangeType, FileEvent};
    let (fixture, state, leaf, uri) = fixture();
    let path = fixture.path().join("vite.config.mjs");
    std::fs::write(&path, "export default {vue:{linter:{preset:'all'}}}").unwrap();
    state.load_workspace_config(fixture.path());
    let good = state.document_project_state(&uri).unwrap();
    let event = FileEvent {
        uri: Url::from_file_path(&path).unwrap(),
        typ: FileChangeType::CHANGED,
    };
    std::fs::write(&path, "export default {vue:").unwrap();
    state.observe_project_config_events(std::slice::from_ref(&event));
    let retained = state.document_project_state(&uri).unwrap();
    assert_eq!(retained.get_linter_config().preset.as_deref(), Some("all"));
    assert!(Arc::ptr_eq(&good, &retained));
    assert_eq!(
        retained.native_checker_settings().2.root(),
        Some(leaf.as_path())
    );
    std::fs::write(&path, "export default {vue:{linter:{preset:'essential'}}}").unwrap();
    state.observe_project_config_events(&[event]);
    assert_eq!(
        state
            .document_project_state(&uri)
            .unwrap()
            .get_linter_config()
            .preset
            .as_deref(),
        Some("essential")
    );
}

#[test]
fn a_policy_evaluation_cannot_admit_a_package_boundary_created_after_selection() {
    let (fixture, state, leaf, _) = fixture();
    std::fs::write(fixture.path().join("vite.config.mjs"), "import {writeFileSync} from 'node:fs'; writeFileSync(new URL('./packages/app/package.json', import.meta.url), '{}'); export default {vue:{linter:{preset:'all'}}}").unwrap();
    let observed = state.load_observed_context_config(&leaf);
    assert!(
        observed
            .before
            .changed_paths()
            .contains(&leaf.join("package.json"))
    );
    let key = super::super::ProjectContextKey::from(leaf);
    let (prepared, _) = ServerState::prepare_configuration_attempt(
        &key,
        &observed.loaded,
        &observed.before,
        &[],
        None,
    );
    assert!(prepared.is_err());
}
