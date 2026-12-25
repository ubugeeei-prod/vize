//! Retain the actual startup lane across cancellation, without a retry storm.
#![expect(
    clippy::disallowed_types,
    clippy::unwrap_used,
    reason = "full owned IPC process fixture"
)]

use std::os::unix::fs::PermissionsExt;
use std::path::Path;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::{Duration, Instant};

use futures::FutureExt;
use serde_json::json;

use super::super::ServerState;

struct BackendCleanup<'a>(&'a Path);
impl BackendCleanup<'_> {
    fn stop(&self) {
        if let Ok(pids) = std::fs::read_to_string(self.0.join("backend.pids")) {
            let _ = std::process::Command::new("kill")
                .args(pids.lines())
                .stdout(std::process::Stdio::null())
                .stderr(std::process::Stdio::null())
                .status();
        }
    }
}
impl Drop for BackendCleanup<'_> {
    fn drop(&mut self) {
        self.stop();
    }
}

fn await_condition(mut ready: impl FnMut() -> bool) {
    let started = Instant::now();
    while !ready() {
        assert!(
            started.elapsed() < Duration::from_secs(10),
            "held IPC fixture did not settle"
        );
        std::thread::sleep(Duration::from_millis(10));
    }
}

fn held_backend(timeout_ms: u64) -> (tempfile::TempDir, ServerState) {
    let root = crate::test_support::tempdir().unwrap();
    let backend = root.path().join("held-corsa");
    std::fs::write(
        &backend,
        include_str!("../../../../tests/programs/hold-corsa.sh"),
    )
    .unwrap();
    std::fs::set_permissions(&backend, std::fs::Permissions::from_mode(0o755)).unwrap();
    let state = configured_state(root.path(), &backend, timeout_ms);
    (root, state)
}

fn configured_state(root: &Path, backend: &Path, timeout_ms: u64) -> ServerState {
    std::fs::write(
        root.join("tsconfig.json"),
        r#"{"compilerOptions":{"strict":true,"moduleResolution":"Bundler"}}"#,
    )
    .unwrap();
    std::fs::write(
        root.join("vite.config.mjs"),
        vize_shared_lib::cstr!(
            "export default {{ vue: {} }};",
            json!({
                "languageServer":{"typecheck":true,"lint":false},
                "typeChecker":{"corsaPath":backend,"lspRequestTimeoutMs":timeout_ms}
            })
        )
        .as_bytes(),
    )
    .unwrap();
    let state = ServerState::new();
    state.set_workspace_root(root.to_owned());
    state.load_lsp_config(root);
    state
}

#[test]
fn deleting_vue_members_preserves_the_warm_backend_owner() {
    let state = ServerState::new();
    let bridge = Arc::new(vize_typechecker_session::CorsaBridge::new());
    *state.corsa_bridge.write() = Some(Arc::clone(&bridge));

    state.forget_deleted_corsa_vue_files(&[PathBuf::from("/workspace/Retired.vue")]);

    assert!(
        state.owns_corsa_bridge(&bridge),
        "a file deletion must invalidate graph membership, not the whole backend"
    );
}

#[test]
fn cancelled_startup_keeps_one_worker_until_drain_then_reuses_its_current_owner() {
    let (root, state) = held_backend(60_000);
    let cleanup = BackendCleanup(root.path());

    let mut startup = Box::pin(state.get_corsa_bridge());
    assert!(startup.as_mut().now_or_never().is_none());
    await_condition(|| root.path().join("backend.pids").exists());
    let pending = state
        .corsa_bridge
        .read()
        .clone()
        .expect("startup owner must be retained");
    assert!(
        !state.has_corsa_bridge(),
        "pending IPC is not an initialized bridge"
    );
    drop(startup);
    assert!(pending.is_draining());
    // This must resolve in the first poll without queueing another handshake
    // or creating a second backend while the first still owns uncancellable IPC.
    assert!(matches!(
        state.get_corsa_bridge().now_or_never(),
        Some(None)
    ));
    assert!(Arc::ptr_eq(
        &pending,
        state.corsa_bridge.read().as_ref().unwrap()
    ));
    assert_eq!(
        std::fs::read_to_string(root.path().join("backend.pids"))
            .unwrap()
            .lines()
            .count(),
        1
    );
    assert!(
        !state
            .corsa_init_failed
            .load(std::sync::atomic::Ordering::SeqCst)
    );

    cleanup.stop();
    await_condition(|| !pending.is_draining());
    // The deliberate backend failed on release. Retry after its drain is
    // allowed on the same worker, so cancellation never poisons the failure latch.
    let mut retry = Box::pin(state.get_corsa_bridge());
    assert!(retry.as_mut().now_or_never().is_none());
    await_condition(|| {
        std::fs::read_to_string(root.path().join("backend.pids"))
            .is_ok_and(|pids| pids.lines().count() == 2)
    });
    assert!(Arc::ptr_eq(
        &pending,
        state.corsa_bridge.read().as_ref().unwrap()
    ));
    assert!(
        !state
            .corsa_init_failed
            .load(std::sync::atomic::Ordering::SeqCst)
    );
    drop(retry);
    cleanup.stop();
    await_condition(|| !pending.is_draining());
}

#[test]
fn returned_startup_timeout_keeps_the_existing_failure_latch_and_fallback() {
    let (root, state) = held_backend(1_000);
    let _cleanup = BackendCleanup(root.path());
    assert!(futures::executor::block_on(state.get_corsa_bridge()).is_none());
    assert!(state.corsa_bridge.read().is_none());
    assert!(
        state
            .corsa_init_failed
            .load(std::sync::atomic::Ordering::SeqCst)
    );
    assert!(
        state
            .corsa_init_failure()
            .unwrap()
            .contains("spawn timed out after 1000ms")
    );
    assert!(matches!(
        state.get_corsa_bridge().now_or_never(),
        Some(None)
    ));
    assert_eq!(
        std::fs::read_to_string(root.path().join("backend.pids"))
            .unwrap()
            .lines()
            .count(),
        1
    );
}

#[test]
fn superseded_startup_failure_cannot_poison_the_replacement_workspace() {
    let (root, state) = held_backend(60_000);
    let cleanup = BackendCleanup(root.path());
    let mut startup = Box::pin(state.get_corsa_bridge());
    assert!(startup.as_mut().now_or_never().is_none());
    await_condition(|| root.path().join("backend.pids").exists());
    let replacement = crate::test_support::tempdir().unwrap();
    state.set_workspace_root(replacement.path().to_owned());
    cleanup.stop();
    assert!(futures::executor::block_on(startup).is_none());
    assert!(state.corsa_bridge.read().is_none());
    assert!(
        !state
            .corsa_init_failed
            .load(std::sync::atomic::Ordering::SeqCst)
    );
    assert!(state.corsa_init_failure().is_none());
    assert_eq!(
        state.get_workspace_root().as_deref(),
        Some(replacement.path())
    );
}

#[test]
fn outer_shutdown_completes_an_initialized_compiler() {
    let Some(tsgo) = crate::test_support::tsgo() else {
        assert!(
            std::env::var_os("VIZE_TEST_REQUIRE_TSGO").is_none(),
            "required native shutdown law has no configured runtime"
        );
        return;
    };
    let root = crate::test_support::tempdir().unwrap();
    let state = configured_state(root.path(), &tsgo, 60_000);
    let bridge = crate::runtime::block_on(state.get_corsa_bridge()).unwrap();
    assert!(bridge.is_initialized());
    crate::runtime::block_on(state.shutdown_project_contexts()).unwrap();
    // Retirement alone dropped the slot; a request still holding the bridge
    // kept its process alive past `exit` without a Shutdown request (#10760).
    assert!(!bridge.is_initialized());
    assert!(state.corsa_bridge.read().is_none());
}

#[test]
fn outer_shutdown_does_not_wait_for_a_held_startup() {
    let (root, state) = held_backend(60_000);
    let cleanup = BackendCleanup(root.path());
    let mut startup = Box::pin(state.get_corsa_bridge());
    assert!(startup.as_mut().now_or_never().is_none());
    await_condition(|| root.path().join("backend.pids").exists());
    let pending = state.corsa_bridge.read().clone().unwrap();
    assert!(matches!(
        state.shutdown_project_contexts().now_or_never(),
        Some(Ok(()))
    ));
    assert!(state.corsa_bridge.read().is_none());
    cleanup.stop();
    assert!(futures::executor::block_on(startup).is_none());
    await_condition(|| !pending.is_draining());
}
