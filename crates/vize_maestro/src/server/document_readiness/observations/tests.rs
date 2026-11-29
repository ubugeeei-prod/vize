//! Weak/live and raw-empty fallbacks must remain distinct.
#![expect(clippy::unwrap_used, reason = "authored URI is a pinned test literal")]
use super::*;
#[test]
fn expired_live_authority_refuses_and_untracked_source_fallbacks_keep_their_raw_revision() {
    let owner = SharedReadiness::default();
    let documents = DocumentStore::new();
    let uri = Url::parse("file:///saved-authority.vue").unwrap();
    documents.open(uri.clone(), "<template/>".into(), 1, "vue".into());
    let (_, producer) = owner.begin(uri.clone(), false);
    producer.scope(true).accepted();
    producer.scope(true).prepared(&documents);
    let source = SourceWitness::capture(&owner, &documents, &uri);
    assert!(source.is_current(&owner, &documents, &uri));
    let weak = Arc::downgrade(&producer.generation);
    owner.current.lock().clear();
    owner.accepted.lock().clear();
    owner.latest.lock().take();
    drop(producer);
    assert!(
        weak.upgrade().is_none(),
        "completion witness must not retain its own producer"
    );
    assert!(!source.is_current(&owner, &documents, &uri));
    documents.close(&uri);
    assert!(
        !source.is_current(&owner, &documents, &uri),
        "expired LIVE is never a closed fallback"
    );
    let empty = SourceWitness::capture(&owner, &documents, &uri);
    assert!(empty.is_closed());
    assert!(empty.is_current(&owner, &documents, &uri));
    documents.open(uri.clone(), "<template/>".into(), 1, "vue".into());
    assert!(!empty.is_current(&owner, &documents, &uri));
    let live = SourceWitness::capture(&owner, &documents, &uri);
    assert!(!live.is_closed());
    assert!(live.is_current(&owner, &documents, &uri));
    documents.open(uri.clone(), "<template/>".into(), 1, "vue".into());
    assert!(
        !live.is_current(&owner, &documents, &uri),
        "same version and bytes still have a new raw revision"
    );
}
