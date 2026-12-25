//! Ordinary document operations detect configuration edits without watch events.
use super::{Arc, ServerState, Url, tests};
use futures::executor::block_on;
use std::path::Path;

fn current(state: &Arc<ServerState>, uri: &Url) -> Arc<ServerState> {
    state.document_project_state(uri).unwrap()
}

fn refresh(state: &Arc<ServerState>, uri: &Url) -> super::config_reload::ProjectConfigChanges {
    block_on(state.refresh_document_configuration_async(uri))
}

fn write_base(path: &Path, target: f64) {
    std::fs::write(
        path,
        serde_json::json!({"vueCompilerOptions":{"target":target}}).to_string(),
    )
    .unwrap();
}

#[test]
fn ordinary_boundary_reloads_inherited_options_and_preserves_sibling_and_unsaved_source() {
    let (fixture, state, a, b) = tests::fixture();
    let root = fixture.path().join("packages/a");
    let base = root.join("base.json");
    write_base(&base, 2.7);
    std::fs::write(root.join("tsconfig.json"), r#"{"extends":"./base.json"}"#).unwrap();
    state.documents.open(
        a.clone(),
        "<template>unsaved</template>".into(),
        7,
        "vue".into(),
    );
    let sibling = current(&state, &b);
    assert_eq!(
        current(&state, &a).type_checker_vue_version().as_str(),
        "2.7"
    );
    assert!(refresh(&state, &a).errors.is_empty());
    let previous = current(&state, &a);
    let generation = state.project_routing_generation();
    assert!(refresh(&state, &a).errors.is_empty());
    assert_eq!(state.project_routing_generation(), generation);
    assert!(Arc::ptr_eq(&previous, &current(&state, &a)));

    write_base(&base, 3.0);
    assert!(refresh(&state, &a).errors.is_empty());
    let next = current(&state, &a);
    assert!(!Arc::ptr_eq(&previous, &next));
    assert_eq!(next.type_checker_vue_version().as_str(), "3");
    assert_eq!(
        next.documents.text(&a).as_deref(),
        Some("<template>unsaved</template>")
    );
    assert_eq!(next.documents.version(&a), Some(7));
    assert!(Arc::ptr_eq(&sibling, &current(&state, &b)));
}

#[test]
fn failed_boundary_retains_owner_without_repeated_errors_and_repairs_new_external_dependency() {
    let (fixture, state, a, _) = tests::fixture();
    let root = fixture.path().join("packages/a");
    let config = root.join("tsconfig.json");
    std::fs::write(&config, r#"{"vueCompilerOptions":{"target":2.7}}"#).unwrap();
    current(&state, &a);
    assert!(refresh(&state, &a).errors.is_empty());
    let previous = current(&state, &a);
    let stamp = previous.corsa_request_stamp();
    let outside = fixture.path().join("shared");
    std::fs::create_dir_all(&outside).unwrap();
    let base = outside.join("new-base.json");
    // A missing base is skipped like `tsc`; a malformed one still rejects.
    std::fs::write(&base, "{").unwrap();
    std::fs::write(&config, r#"{"extends":"../../shared/new-base.json"}"#).unwrap();
    let rejected = refresh(&state, &a);
    assert_eq!(rejected.errors.len(), 1);
    assert!(Arc::ptr_eq(&previous, &current(&state, &a)));
    assert!(stamp.is_current(&previous));
    let watched = state.configuration_watch_paths();
    assert!(watched.contains(&super::paths::physical_path(&base)));
    assert!(refresh(&state, &a).errors.is_empty());
    assert!(Arc::ptr_eq(&previous, &current(&state, &a)));
    write_base(&base, 3.0);
    assert!(refresh(&state, &a).errors.is_empty());
    assert_eq!(current(&state, &a).type_checker_vue_version().as_str(), "3");
    assert!(!Arc::ptr_eq(&previous, &current(&state, &a)));
}

#[test]
fn vite_factory_runs_once_per_attempt_and_stable_or_failed_boundaries_do_not_evaluate_again() {
    let (fixture, state, a, _) = tests::fixture();
    let root = fixture.path().join("packages/a");
    let counter = root.join("factory-count.txt");
    std::fs::write(&counter, "").unwrap();
    let config = root.join("vite.config.mjs");
    let source = "import { appendFileSync } from 'node:fs'; export default () => { appendFileSync(new URL('./factory-count.txt', import.meta.url), 'x'); return {vue:{languageServer:{hover:false}}}; };";
    std::fs::write(&config, source).unwrap();
    current(&state, &a);
    assert_eq!(std::fs::read_to_string(&counter).unwrap(), "x");
    assert!(refresh(&state, &a).errors.is_empty());
    assert_eq!(std::fs::read_to_string(&counter).unwrap(), "x");
    let stable = current(&state, &a);
    assert!(refresh(&state, &a).errors.is_empty());
    assert_eq!(std::fs::read_to_string(&counter).unwrap(), "x");
    assert!(Arc::ptr_eq(&stable, &current(&state, &a)));

    let tsconfig = root.join("tsconfig.json");
    std::fs::write(root.join("missing-base.json"), "{").unwrap();
    std::fs::write(&tsconfig, r#"{"extends":"./missing-base.json"}"#).unwrap();
    assert_eq!(refresh(&state, &a).errors.len(), 1);
    assert_eq!(std::fs::read_to_string(&counter).unwrap(), "xx");
    assert!(refresh(&state, &a).errors.is_empty());
    assert_eq!(std::fs::read_to_string(&counter).unwrap(), "xx");
    assert!(Arc::ptr_eq(&stable, &current(&state, &a)));
    std::fs::write(&tsconfig, "{}").unwrap();
    assert!(refresh(&state, &a).errors.is_empty());
    assert_eq!(std::fs::read_to_string(&counter).unwrap(), "xxx");
    assert!(!Arc::ptr_eq(&stable, &current(&state, &a)));
}

#[test]
fn incomplete_failed_package_resolution_retries_after_a_save_or_watch_event_without_repeating_notification()
 {
    let (fixture, state, a, _) = tests::fixture();
    let root = fixture.path().join("packages/a");
    let config = root.join("vite.config.mjs");
    let counter = root.join("factory-count.txt");
    std::fs::write(&counter, "").unwrap();
    current(&state, &a);
    assert!(refresh(&state, &a).errors.is_empty());
    let retained = current(&state, &a);
    std::fs::write(&config, "import { appendFileSync } from 'node:fs'; export default async () => { appendFileSync(new URL('./factory-count.txt', import.meta.url), 'x'); const {vue} = await import('missing-editor-plugin'); return {vue}; };").unwrap();
    assert_eq!(refresh(&state, &a).errors.len(), 1);
    assert_eq!(std::fs::read_to_string(&counter).unwrap(), "x");
    assert!(refresh(&state, &a).errors.is_empty());
    assert_eq!(std::fs::read_to_string(&counter).unwrap(), "x");
    assert!(Arc::ptr_eq(&retained, &current(&state, &a)));
    let installed = root.join("node_modules/missing-editor-plugin");
    std::fs::create_dir_all(&installed).unwrap();
    std::fs::write(
        installed.join("package.json"),
        r#"{"type":"module","exports":"./index.mjs"}"#,
    )
    .unwrap();
    std::fs::write(
        installed.join("index.mjs"),
        "export const vue = {languageServer:{hover:true}};",
    )
    .unwrap();
    // The install is not observable; the save or watch event it causes is.
    state.observe_configuration_retry_trigger();
    assert!(refresh(&state, &a).errors.is_empty());
    assert_eq!(std::fs::read_to_string(&counter).unwrap(), "xx");
    assert!(current(&state, &a).lsp_features().hover);
    assert!(!Arc::ptr_eq(&retained, &current(&state, &a)));
    // The newly reported installed graph is confirmed without retiring an
    // unchanged semantic owner or invalidating its in-flight native requests.
    let confirmed = current(&state, &a);
    let pending = confirmed.corsa_request_stamp();
    assert!(refresh(&state, &a).errors.is_empty());
    assert_eq!(std::fs::read_to_string(&counter).unwrap(), "xxx");
    assert!(Arc::ptr_eq(&confirmed, &current(&state, &a)));
    assert!(pending.is_current(&confirmed));
    assert!(refresh(&state, &a).errors.is_empty());
    assert_eq!(std::fs::read_to_string(&counter).unwrap(), "xxx");
}

#[test]
fn a_known_input_edit_after_confirmation_preparation_still_replaces_the_owner() {
    let (fixture, state, a, _) = tests::fixture();
    let root = fixture.path().join("packages/a");
    let config = root.join("vite.config.mjs");
    std::fs::write(
        root.join("policy.mjs"),
        "export default {languageServer:{hover:false}};",
    )
    .unwrap();
    std::fs::write(
        &config,
        "import vue from './policy.mjs'; export default {vue};",
    )
    .unwrap();
    let previous = current(&state, &a);
    let stamp = previous.corsa_request_stamp();
    let key = super::ProjectContextKey::from(root.clone());
    let record = state
        .configuration_records()
        .into_iter()
        .find(|(candidate, _)| candidate == &key)
        .unwrap()
        .1;
    assert!(record.stable_confirmation());
    let mut scope = super::watched::ConfigEventScope::for_owners(vec![key.clone()]);
    scope
        .confirmations
        .push((key, record.input_observations().clone()));
    let edited = config.clone();
    super::lock_order_tests::at_config_install(move || {
        let mut bytes = std::fs::read(&edited).unwrap();
        bytes.extend_from_slice(b"\n// a real edit after checked evaluation\n");
        std::fs::write(edited, bytes).unwrap();
    });
    let result = state.apply_project_config_paths(&[Url::from_file_path(config).unwrap()], scope);
    assert!(result.errors.is_empty());
    let next = current(&state, &a);
    assert!(!Arc::ptr_eq(&previous, &next));
    assert!(!stamp.is_current(&previous));
    assert!(!next.lsp_features().hover);
}

#[test]
fn incomplete_resolution_retries_once_per_save_or_watch_event_without_claiming_changes() {
    let (fixture, state, a, _) = tests::fixture();
    let root = fixture.path().join("packages/a");
    let counter = root.join("factory-count.txt");
    std::fs::write(&counter, "").unwrap();
    current(&state, &a);
    assert!(refresh(&state, &a).errors.is_empty());
    let retained = current(&state, &a);
    std::fs::write(root.join("vite.config.mjs"), "import {appendFileSync} from 'node:fs'; export default async () => { appendFileSync(new URL('./factory-count.txt', import.meta.url), 'x'); await import('missing-editor-watch-plugin'); return {vue:{}}; };").unwrap();
    assert_eq!(refresh(&state, &a).errors.len(), 1);
    let record = state
        .configuration_records()
        .into_iter()
        .find(|(key, _)| key.root == root)
        .unwrap()
        .1;
    assert!(
        record.paths().len() > 1,
        "the known watch graph remains available"
    );
    assert!(
        record.retry_required(),
        "unobservable resolution can repair elsewhere"
    );
    assert!(
        record.changes().is_empty(),
        "retry eligibility is not a physical edit"
    );
    assert_eq!(std::fs::read_to_string(&counter).unwrap(), "x");
    // Ordinary requests serve the last good configuration without evaluating
    // the Vite config again; nothing observable can have repaired it.
    for _ in 0..3 {
        assert!(refresh(&state, &a).errors.is_empty());
    }
    assert_eq!(std::fs::read_to_string(&counter).unwrap(), "x");
    state.observe_configuration_retry_trigger();
    let retried = refresh(&state, &a);
    assert!(
        retried.errors.is_empty(),
        "the same real failure is not reported twice"
    );
    assert!(
        retried.configuration_events.is_empty(),
        "no unchanged watch candidate is attributed as an edit"
    );
    assert_eq!(
        std::fs::read_to_string(&counter).unwrap(),
        "xx",
        "one retry for the save or watch event, with one factory evaluation"
    );
    assert!(refresh(&state, &a).errors.is_empty());
    assert_eq!(std::fs::read_to_string(&counter).unwrap(), "xx");
    assert!(Arc::ptr_eq(&retained, &current(&state, &a)));
}

#[test]
fn retry_notices_distinguish_new_failures_from_physical_changes() {
    let (fixture, state, a, _) = tests::fixture();
    let root = fixture.path().join("packages/a");
    let config = root.join("vite.config.mjs");
    let counter = root.join("factory-count.txt");
    std::fs::write(&counter, "").unwrap();
    current(&state, &a);
    assert!(refresh(&state, &a).errors.is_empty());
    let retained = current(&state, &a);
    let source = "import {appendFileSync} from 'node:fs'; export default async () => { appendFileSync(new URL('./factory-count.txt', import.meta.url), 'x'); await import('missing-editor-notice-plugin'); return {vue:{}}; };";
    std::fs::write(&config, source).unwrap();
    let first = refresh(&state, &a);
    let root_uri = Url::from_file_path(&root).unwrap();
    let config_uri = Url::from_file_path(&config).unwrap();
    assert_eq!(first.errors, vec![tower_lsp::lsp_types::ShowMessageParams {
        typ: tower_lsp::lsp_types::MessageType::ERROR,
        message: vize_shared_lib::cstr!("Vize could not reload project configuration for {root_uri} after changes to {config_uri}. Keeping the last good configuration.").into(),
    }]);
    state.observe_configuration_retry_trigger();
    let repeat = refresh(&state, &a);
    assert!(repeat.errors.is_empty());
    assert!(repeat.configuration_events.is_empty());
    assert_eq!(std::fs::read_to_string(&counter).unwrap(), "xx");

    // Installing an unobserved bare package can change the actual failure even
    // while every known configuration input remains byte-identical.
    let installed = root.join("node_modules/missing-editor-notice-plugin");
    std::fs::create_dir_all(&installed).unwrap();
    std::fs::write(
        installed.join("package.json"),
        r#"{"type":"module","exports":"./index.mjs"}"#,
    )
    .unwrap();
    std::fs::write(
        installed.join("index.mjs"),
        "throw new Error('a distinct installed plugin failure');",
    )
    .unwrap();
    state.observe_configuration_retry_trigger();
    let distinct = refresh(&state, &a);
    assert!(distinct.configuration_events.is_empty());
    assert_eq!(distinct.errors, vec![tower_lsp::lsp_types::ShowMessageParams {
        typ: tower_lsp::lsp_types::MessageType::ERROR,
        message: vize_shared_lib::cstr!("Vize could not reload project configuration for {root_uri}. Keeping the last good configuration.").into(),
    }]);
    state.observe_configuration_retry_trigger();
    assert!(refresh(&state, &a).errors.is_empty());
    assert_eq!(std::fs::read_to_string(&counter).unwrap(), "xxxx");

    // The same failure after a genuine config edit must remain visible. The
    // appended comment does not move the original throw or factory positions.
    std::fs::write(
        &config,
        vize_shared_lib::cstr!("{source}\n// physical edit\n").as_bytes(),
    )
    .unwrap();
    let edited = refresh(&state, &a);
    assert_eq!(edited.errors, first.errors);
    assert_eq!(edited.configuration_events, vec![config_uri]);
    assert_eq!(std::fs::read_to_string(&counter).unwrap(), "xxxxx");
    assert!(Arc::ptr_eq(&retained, &current(&state, &a)));
    assert_eq!(
        std::fs::read(&config).unwrap(),
        vize_shared_lib::cstr!("{source}\n// physical edit\n").as_bytes()
    );
}

#[test]
fn unknown_failure_identity_keeps_strict_full_error_comparison() {
    let (_fixture, state, a, _) = tests::fixture();
    current(&state, &a);
    let mut record = state.configuration_records().pop().unwrap().1;
    record.mark_failure_notified("exact first error\nwith its complete path", None);
    assert!(record.repeats_notified_failure("exact first error\nwith its complete path", None));
    assert!(!record.repeats_notified_failure("exact first error\nwith a different path", None));
    assert!(!record.repeats_notified_failure("exact first error\nwith its complete path\n", None));
}

#[test]
fn known_path_membership_matches_original_vec_with_absence_duplicates_and_new_paths() {
    let (fixture, state, a, _) = tests::fixture();
    let owner = current(&state, &a);
    let mut raw = owner.project_contexts.loaded_config.read().clone().unwrap();
    let root = fixture.path().join("packages/a");
    let file = root.join("policy.mjs");
    let absent = root.join("optional-base.json");
    let new = root.join("new-helper.mjs");
    std::fs::write(&file, "export default {};").unwrap();
    std::fs::create_dir(root.join("alias")).unwrap();
    let lexical_alias = root.join("alias/../policy.mjs");
    let mut before =
        vize_typechecker::ConfigurationObservations::capture(&[file.clone(), absent.clone()]);
    before.extend(&before.clone());
    let original_paths = before.paths();
    let compiler = vize_typechecker::ConfigurationObservations::default();
    for (paths, expected) in [
        (vec![], false),
        (vec![file.clone(), file.clone()], false),
        (vec![absent.clone(), absent.clone()], false),
        (vec![new.clone()], true),
        (vec![file.clone(), absent.clone(), new], true),
        // Keep lexical Path equality, even when a different spelling resolves.
        (vec![lexical_alias], true),
    ] {
        raw.watch_dependencies = paths;
        let original = raw
            .watch_dependencies
            .iter()
            .any(|path| !original_paths.contains(path));
        assert_eq!(original, expected);
        let checked = super::freshness::ConfigurationObservation::checked(
            &raw, &raw, &before, &compiler, None,
        );
        assert_eq!(checked.needs_confirmation(), original);
        assert_eq!(before.paths(), original_paths);
    }
    // A known absent candidate remains known, while its real creation is still
    // retained as a physical change by the complete original observations.
    std::fs::write(&absent, "{}").unwrap();
    raw.watch_dependencies = vec![absent.clone(), file];
    let checked =
        super::freshness::ConfigurationObservation::checked(&raw, &raw, &before, &compiler, None);
    assert!(!checked.needs_confirmation());
    assert_eq!(checked.changes(), vec![absent.clone()]);
    assert_eq!(before.changed_paths(), vec![absent]);
}

#[test]
fn workspace_watch_union_preserves_per_root_dependencies_and_failed_observations() {
    let fixture = crate::test_support::tempdir().unwrap();
    let canonical_root = fixture.path().canonicalize().unwrap();
    let root = canonical_root.as_path();
    let state = Arc::new(ServerState::new());
    state.apply_project_path_identity(root, Some(root));
    let mut loaded = super::super::config::host::load_lsp_config_snapshot(Some(root));
    let common = root.join("common-config.json");
    loaded.watch_dependencies = vec![common.clone(), common.clone()];
    let observation = super::freshness::ConfigurationObservation::initial(
        &loaded,
        &loaded,
        Default::default(),
        true,
        None,
        false,
    );
    state
        .project_contexts
        .configuration_attempts
        .lock()
        .insert(root.to_path_buf().into(), observation.clone());
    let primary = root.join("primary-last-good.json");
    state
        .project_contexts
        .config_dependencies
        .write()
        .push(primary.clone());
    let mut expected = vec![common.clone(), primary];
    // Each root has a latest failed attempt plus a referenced owner whose
    // admitted dependency must remain watched even when absent from that attempt.
    for index in 0..64 {
        let package = root.join(vize_shared_lib::cstr!("packages/{index}").as_str());
        let missing = package.join("missing-base.json");
        let admitted = package.join("last-good-helper.mjs");
        let mut raw = loaded.clone();
        raw.watch_dependencies = vec![common.clone(), missing.clone()];
        raw.watch_dependencies_complete = false;
        let failed = super::freshness::ConfigurationObservation::initial(
            &raw,
            &raw,
            Default::default(),
            false,
            None,
            false,
        );
        state
            .project_contexts
            .configuration_attempts
            .lock()
            .insert(package.clone().into(), failed);
        raw.project.dependencies = vec![admitted.clone(), common.clone()];
        let key = super::ProjectContextKey {
            root: package,
            tsconfig: Some(root.join(vize_shared_lib::cstr!("leaf-{index}.json").as_str())),
            inferred: false,
        };
        let context = Arc::new(super::registry::ProjectContext::new(key.clone()));
        context.provide_snapshot(
            super::ObservedLspConfig {
                loaded: raw,
                before: Default::default(),
                needs_confirmation: true,
            },
            false,
        );
        state.project_contexts.contexts.lock().insert(key, context);
        expected.extend([missing, admitted]);
    }
    // A context without any observation root was never in the old per-root
    // expansion, even if it already carries a lazy config snapshot.
    let unobserved = root.join("unobserved");
    let mut raw = loaded;
    raw.project.dependencies = vec![unobserved.join("not-yet-watched.json")];
    let context = Arc::new(super::registry::ProjectContext::new(unobserved.clone()));
    context.provide_snapshot(
        super::ObservedLspConfig {
            loaded: raw,
            before: Default::default(),
            needs_confirmation: true,
        },
        false,
    );
    state
        .project_contexts
        .contexts
        .lock()
        .insert(unobserved.into(), context);
    let mut previous = state
        .configuration_records()
        .into_iter()
        .flat_map(|(key, _)| state.configuration_watch_paths_for_root(&key.root))
        .collect::<Vec<_>>();
    previous.sort();
    previous.dedup();
    expected.sort();
    expected.dedup();
    assert_eq!(previous, expected);
    assert_eq!(state.configuration_watch_paths(), expected);
}
