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

// Compare the complete selection namespace. The host separately owns imported
// modules and checker inputs; none of those paths are used as policy candidates,
// and package manifests never take part in the selection.
fn assert_policy_candidates(observed: &ObservedLspConfig, directories: &[&Path]) {
    let names = || {
        VITE.iter()
            .chain(RETIRED.iter())
            .copied()
            .chain(std::iter::once("package.json"))
    };
    let mut expected = directories
        .iter()
        .flat_map(|directory| {
            VITE.iter()
                .chain(RETIRED.iter())
                .map(move |name| directory.join(name))
        })
        .collect::<Vec<_>>();
    expected.sort();
    expected.dedup();
    let project = |paths: Vec<std::path::PathBuf>| {
        let mut selected = paths
            .into_iter()
            .filter(|path| {
                directories
                    .iter()
                    .any(|directory| path.parent() == Some(*directory))
                    && path
                        .file_name()
                        .is_some_and(|name| names().any(|candidate| name == candidate))
            })
            .collect::<Vec<_>>();
        selected.sort();
        selected.dedup();
        selected
    };
    assert_eq!(project(observed.before.paths()), expected);
    assert_eq!(
        project(observed.loaded.watch_dependencies.clone()),
        expected
    );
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
    let expected = vize_typechecker::CompilerConfigurationSnapshot::capture(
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
fn unconfigured_packages_adopt_workspace_policy_but_separate_workspace_folders_do_not() {
    let (fixture, state, leaf, uri) = fixture();
    std::fs::write(
        fixture.path().join("vite.config.mjs"),
        "export default {vue:{linter:{preset:'all'}}}",
    )
    .unwrap();
    std::fs::write(leaf.join("package.json"), "{}").unwrap();
    state.load_workspace_config(fixture.path());
    let context = state.document_project_state(&uri).unwrap();
    assert_eq!(context.get_linter_config().preset.as_deref(), Some("all"));
    assert_eq!(
        context.native_checker_settings().2.root(),
        Some(leaf.as_path())
    );
    let isolated = Arc::new(ServerState::new());
    isolated.set_workspace_root(leaf.clone());
    isolated.set_workspace_folders(vec![leaf.clone()]);
    let loaded = isolated.load_observed_context_config(&leaf);
    assert_eq!(loaded.loaded.source_path, None);
    assert_eq!(loaded.loaded.linter.preset, None);
}

#[test]
fn a_package_without_typescript_project_adopts_workspace_policy() {
    let fixture = crate::test_support::tempdir().unwrap();
    let root = fixture.path();
    let package = root.join("packages/pkg");
    std::fs::create_dir_all(package.join("src")).unwrap();
    std::fs::write(
        root.join("vite.config.mjs"),
        "export default {vue:{linter:{rules:{'vue/component-file-name-casing':'error'}},entries:[{files:['**/*.test.vue'],linter:{rules:{'vue/component-file-name-casing':'off'}}}]}}",
    )
    .unwrap();
    std::fs::write(package.join("package.json"), "{}").unwrap();
    let state = Arc::new(ServerState::new());
    state.set_workspace_root(root.to_path_buf());
    state.set_workspace_folders(vec![root.to_path_buf()]);
    let severity = |name: &str| {
        let source = package.join("src").join(name);
        std::fs::write(&source, "<template><div /></template>").unwrap();
        let uri = Url::from_file_path(source).unwrap();
        let context = state.document_project_state(&uri).unwrap();
        assert_eq!(
            context.project_contexts.key.read().as_ref().unwrap().root,
            package
        );
        let (linter, _, _) = context.linter_settings_for_uri(&uri).unwrap();
        linter.rules.get("vue/component-file-name-casing").copied()
    };
    state.load_workspace_config(root);
    assert_eq!(
        severity("probe_control.vue"),
        Some(vize_shared_lib::config::LintRuleSeverity::Error)
    );
    assert_eq!(
        severity("Probe.test.vue"),
        Some(vize_shared_lib::config::LintRuleSeverity::Off)
    );
}

#[test]
fn missing_parent_config_and_package_markers_are_observed_before_selection() {
    let (fixture, state, leaf, _) = fixture();
    let observed = state.load_observed_context_config(&leaf);
    let middle = fixture.path().join("packages");
    assert_policy_candidates(&observed, &[&leaf, &middle, fixture.path()]);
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
        Some(&vize_shared_lib::config::LintRuleSeverity::Error)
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
fn a_package_marker_created_during_policy_evaluation_does_not_change_selection() {
    let (fixture, state, leaf, _) = fixture();
    std::fs::write(fixture.path().join("vite.config.mjs"), "import {writeFileSync} from 'node:fs'; writeFileSync(new URL('./packages/app/package.json', import.meta.url), '{}'); export default {vue:{linter:{preset:'all'}}}").unwrap();
    let observed = state.load_observed_context_config(&leaf);
    assert!(observed.before.changed_paths().is_empty());
    assert_eq!(observed.loaded.linter.preset.as_deref(), Some("all"));
    let key = super::super::ProjectContextKey::from(leaf);
    let (prepared, _) = ServerState::prepare_configuration_attempt(
        &key,
        &observed.loaded,
        &observed.before,
        &[],
        None,
    );
    assert!(prepared.is_ok());
}

#[test]
fn retired_child_and_intermediate_configs_keep_migration_errors_and_repair_dependencies() {
    let (fixture, state, leaf, _) = fixture();
    std::fs::write(
        fixture.path().join("vite.config.mjs"),
        "export default {vue:{linter:{preset:'all'}}}",
    )
    .unwrap();
    let middle = fixture.path().join("packages");
    for (directory, traversed) in [
        (&leaf, vec![leaf.as_path()]),
        (&middle, vec![leaf.as_path(), middle.as_path()]),
    ] {
        for name in RETIRED {
            let path = directory.join(name);
            let missing = state.load_observed_context_config(&leaf);
            assert!(missing.loaded.valid);
            assert_policy_candidates(&missing, &[&leaf, &middle, fixture.path()]);
            std::fs::write(&path, "retired configuration must never evaluate").unwrap();
            assert_eq!(missing.before.changed_paths(), vec![path.clone()]);
            let rejected = state.load_observed_context_config(&leaf);
            assert!(!rejected.loaded.valid);
            assert_eq!(
                rejected.loaded.error.as_deref(),
                Some(
                    "vize.config.* is no longer supported; move Vue settings to vue: in vite.config.* and TypeScript settings to tsconfig.json"
                )
            );
            assert_policy_candidates(&rejected, &traversed);
            std::fs::remove_file(&path).unwrap();
            assert_eq!(rejected.before.changed_paths(), vec![path]);
            let repaired = state.load_observed_context_config(&leaf);
            assert!(repaired.loaded.valid);
            assert_eq!(repaired.loaded.linter.preset.as_deref(), Some("all"));
        }
    }
}

#[test]
fn non_regular_child_and_intermediate_configs_keep_the_canonical_failure_and_repair() {
    let (fixture, state, leaf, _) = fixture();
    std::fs::write(
        fixture.path().join("vite.config.mjs"),
        "export default {vue:{linter:{preset:'all'}}}",
    )
    .unwrap();
    let middle = fixture.path().join("packages");
    for (directory, traversed) in [
        (&leaf, vec![leaf.as_path()]),
        (&middle, vec![leaf.as_path(), middle.as_path()]),
    ] {
        for name in VITE {
            let path = directory.join(name);
            let missing = state.load_observed_context_config(&leaf);
            assert_eq!(missing.loaded.linter.preset.as_deref(), Some("all"));
            std::fs::create_dir(&path).unwrap();
            assert_eq!(missing.before.changed_paths(), vec![path.clone()]);
            let canonical = super::super::load_observed_lsp_config_snapshot(
                Some(directory),
                &state.configuration_evaluation_session(),
            );
            assert!(!canonical.loaded.valid);
            let rejected = state.load_observed_context_config(&leaf);
            assert_eq!(rejected.loaded.valid, canonical.loaded.valid);
            // Fresh evaluations may use different host-owned runtime adapters.
            // Their opaque identity preserves source, exit status and every
            // other stderr byte; the editor-visible error remains untouched.
            assert_eq!(
                rejected.loaded.failure_identity,
                canonical.loaded.failure_identity
            );
            if canonical.loaded.failure_identity.is_none() {
                assert_eq!(rejected.loaded.error, canonical.loaded.error);
            } else {
                assert!(rejected.loaded.error.is_some());
            }
            assert_eq!(rejected.loaded.source_path, canonical.loaded.source_path);
            assert_policy_candidates(&rejected, &traversed);
            std::fs::remove_dir(&path).unwrap();
            assert_eq!(rejected.before.changed_paths(), vec![path]);
            let repaired = state.load_observed_context_config(&leaf);
            assert!(repaired.loaded.valid);
            assert_eq!(repaired.loaded.linter.preset.as_deref(), Some("all"));
        }
    }
}

#[test]
fn a_child_config_replaced_by_a_directory_retains_its_last_good_policy_and_repairs() {
    use tower_lsp::lsp_types::{FileChangeType, FileEvent};
    let (fixture, state, leaf, uri) = fixture();
    std::fs::write(
        fixture.path().join("vite.config.mjs"),
        "export default {vue:{linter:{preset:'all'}}}",
    )
    .unwrap();
    let path = leaf.join("vite.config.mjs");
    std::fs::write(&path, "export default {vue:{linter:{preset:'essential'}}}").unwrap();
    state.load_workspace_config(fixture.path());
    let good = state.document_project_state(&uri).unwrap();
    assert_eq!(
        good.get_linter_config().preset.as_deref(),
        Some("essential")
    );
    let event = FileEvent {
        uri: Url::from_file_path(&path).unwrap(),
        typ: FileChangeType::CHANGED,
    };
    std::fs::remove_file(&path).unwrap();
    std::fs::create_dir(&path).unwrap();
    state.observe_project_config_events(std::slice::from_ref(&event));
    let retained = state.document_project_state(&uri).unwrap();
    assert_eq!(
        retained.get_linter_config().preset.as_deref(),
        Some("essential")
    );
    assert!(Arc::ptr_eq(&good, &retained));
    assert_eq!(
        retained.native_checker_settings().2.root(),
        Some(leaf.as_path())
    );
    std::fs::remove_dir(&path).unwrap();
    std::fs::write(
        &path,
        "export default {vue:{linter:{preset:'incremental'}}}",
    )
    .unwrap();
    state.observe_project_config_events(&[event]);
    let repaired = state.document_project_state(&uri).unwrap();
    assert_eq!(
        repaired.get_linter_config().preset.as_deref(),
        Some("incremental")
    );
    assert!(!Arc::ptr_eq(&retained, &repaired));
    assert_eq!(
        repaired.native_checker_settings().2.root(),
        Some(leaf.as_path())
    );
}
