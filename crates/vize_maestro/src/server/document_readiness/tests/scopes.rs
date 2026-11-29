//! Poll ownership cannot leak across interleaving, nesting, abort or panic.
use super::*;
use futures::{Future, task::noop_waker_ref};

#[test]
fn exact_ingress_scope_survives_pending_and_restores_nested_or_foreign_polls() {
    let first = SharedReadiness::default();
    let second = SharedReadiness::default();
    let uri = Url::parse("file:///owned.vue").unwrap();
    let foreign = Url::parse("file:///foreign.vue").unwrap();
    let (_, notification) = first.begin(uri.clone(), false);
    let stamp = first.capture_read(&uri);
    let mut pending = Box::pin(context::run(
        first.before_read(&uri),
        Some(context::Scope::Read(stamp.clone())),
    ));
    let mut poll = Context::from_waker(noop_waker_ref());
    assert!(matches!(pending.as_mut().poll(&mut poll), Poll::Pending));
    assert!(context::empty());
    let other = second.capture_read(&uri);
    crate::runtime::block_on(context::run(
        async {
            assert!(second.before_read(&uri).await.is_ok());
            assert!(first.before_read(&uri).await.is_err());
            assert!(second.before_read(&foreign).await.is_err());
            context::run(
                async {
                    assert!(context::empty());
                },
                None,
            )
            .await;
            assert!(second.before_read(&uri).await.is_ok());
        },
        Some(context::Scope::Read(other)),
    ));
    assert!(context::empty());
    notification
        .scope(true)
        .prepared(&crate::document::DocumentStore::new());
    assert!(crate::runtime::block_on(pending).is_ok());
    assert!(context::empty());
    let failed = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        crate::runtime::block_on(context::run(
            async {
                panic!("scoped unwind");
            },
            Some(context::Scope::Read(stamp)),
        ))
    }));
    assert!(failed.is_err());
    assert!(context::empty());
}

#[test]
fn old_same_version_trigger_cannot_adopt_a_new_current_native_stamp() {
    let (case, _) = fixture();
    let root = tempfile::tempdir().unwrap();
    let uri = Url::from_file_path(root.path().join("App.vue")).unwrap();
    let mut transport = Transport::new(true);
    initialize(
        &mut transport,
        root.path(),
        case["initializationOptions"].clone(),
    );
    let owner = transport.state.clone();
    owner.documents.open(
        uri.clone(),
        case["files"]["App.vue"].as_str().unwrap().into(),
        1,
        "vue".into(),
    );
    let (_, old) = transport.readiness.begin(uri.clone(), false);
    let trigger = old.scope(true);
    trigger.accepted();
    trigger.prepared(&owner.documents);
    owner.documents.close(&uri);
    owner.documents.open(
        uri.clone(),
        case["steps"][2]["contentChanges"][0]["text"]
            .as_str()
            .unwrap()
            .into(),
        1,
        "vue".into(),
    );
    let (_, current) = transport.readiness.begin(uri.clone(), false);
    current.scope(true).accepted();
    current.scope(true).prepared(&owner.documents);
    let fresh = owner.corsa_request_stamp();
    assert!(fresh.is_current(&owner));
    let result = crate::runtime::block_on(context::run(
        async {
            assert!(
                transport
                    .server
                    .collect_diagnostics_unlocked(&uri, Some(1))
                    .await
                    .is_none()
            );
            transport
                .server
                .publish_importer_diagnostics(&uri, Some(1))
                .await
        },
        Some(context::Scope::Notification(trigger)),
    ));
    assert!(result.is_empty());
    assert!(fresh.is_current(&owner));
    assert!(!owner.has_corsa_bridge());
}

#[test]
fn replaced_complete_claim_cannot_enqueue_or_remove_its_newer_owner() {
    let state = ServerState::new();
    let uri = Url::parse("file:///claim.vue").unwrap();
    state
        .documents
        .open(uri.clone(), "<template/>".into(), 1, "vue".into());
    let stamp = state.corsa_request_stamp();
    let document = state.diagnostic_lock(&uri);
    let old = document
        .claim(&state, &uri, 1, stamp, &[], true)
        .ok()
        .flatten()
        .unwrap();
    let new = document
        .claim(&state, &uri, 1, stamp, &[], true)
        .ok()
        .flatten()
        .unwrap();
    assert_eq!(old.enqueue(&state, &uri, || 1), None);
    drop(old);
    assert_eq!(new.enqueue(&state, &uri, || 2), Some(2));
    new.finish();
}
