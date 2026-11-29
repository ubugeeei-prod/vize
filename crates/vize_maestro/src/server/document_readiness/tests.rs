//! Forced admitted-open overlap and same-version reopen over real JSON-RPC IO.
#![expect(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::indexing_slicing,
    reason = "pinned JSON packets and controlled transport barriers are exact test fixtures"
)]
use super::super::ServerState;
use super::*;
use serde_json::{Value, json};
use std::{cell::RefCell, sync::atomic::Ordering};

mod ingress;
mod io;
mod milestones;
mod scopes;
use io::Transport;

#[derive(Clone, Copy, PartialEq)]
enum Phase {
    BeforeOpen,
    BeforeClose,
    OpenTail,
    CloseTail,
    CloseImporters,
    Publication,
    SaveReady,
}
struct Hook {
    uri: Url,
    phase: Phase,
    entered: Arc<Mutex<Option<Arc<ServerState>>>>,
    claimed: Arc<std::sync::atomic::AtomicBool>,
    release: oneshot::Receiver<()>,
    finished: Arc<std::sync::atomic::AtomicBool>,
}
struct Hold {
    entered: Arc<Mutex<Option<Arc<ServerState>>>>,
    claimed: Arc<std::sync::atomic::AtomicBool>,
    release: oneshot::Sender<()>,
    finished: Arc<std::sync::atomic::AtomicBool>,
}
thread_local! { static HOLD: RefCell<Option<Hook>> = const { RefCell::new(None) }; }
fn hold_phase(uri: &Url, phase: Phase) -> Hold {
    let (sender, receiver) = oneshot::channel();
    let entered = Arc::new(Mutex::new(None));
    let claimed = Arc::new(std::sync::atomic::AtomicBool::new(false));
    let finished = Arc::new(std::sync::atomic::AtomicBool::new(false));
    HOLD.with(|slot| {
        assert!(slot.borrow().is_none());
        *slot.borrow_mut() = Some(Hook {
            uri: uri.clone(),
            phase,
            entered: entered.clone(),
            claimed: claimed.clone(),
            release: receiver,
            finished: finished.clone(),
        });
    });
    Hold {
        entered,
        claimed,
        release: sender,
        finished,
    }
}
fn hold(uri: &Url, closed: bool) -> Hold {
    hold_phase(
        uri,
        if closed {
            Phase::BeforeClose
        } else {
            Phase::BeforeOpen
        },
    )
}
async fn pause_phase(phase: Phase, uri: &Url, owner: &Arc<ServerState>, claimed: bool) {
    let hook = take_hook(phase, uri);
    if let Some(hook) = hook {
        hook.claimed.store(claimed, Ordering::SeqCst);
        *hook.entered.lock() = Some(owner.clone());
        hook.release
            .await
            .expect("controlled source boundary was not released");
    }
}
fn take_hook(phase: Phase, uri: &Url) -> Option<Hook> {
    HOLD.with(|slot| {
        let mut slot = slot.borrow_mut();
        if slot
            .as_ref()
            .is_some_and(|hook| hook.uri == *uri && hook.phase == phase)
        {
            slot.take()
        } else {
            None
        }
    })
}
pub(in crate::server) struct SaveCompletion(Arc<std::sync::atomic::AtomicBool>);
impl Drop for SaveCompletion {
    fn drop(&mut self) {
        self.0.store(true, Ordering::SeqCst);
    }
}
pub(in crate::server) async fn pause_save_ready(
    uri: &Url,
    owner: &Arc<ServerState>,
) -> Option<SaveCompletion> {
    let hook = take_hook(Phase::SaveReady, uri)?;
    *hook.entered.lock() = Some(owner.clone());
    hook.release
        .await
        .expect("controlled saved-source boundary was not released");
    Some(SaveCompletion(hook.finished))
}
pub(in crate::server) async fn pause(closed: bool, uri: &Url, owner: &Arc<ServerState>) {
    pause_phase(
        if closed {
            Phase::BeforeClose
        } else {
            Phase::BeforeOpen
        },
        uri,
        owner,
        false,
    )
    .await;
}
pub(in crate::server) async fn pause_tail(closed: bool, uri: &Url, owner: &Arc<ServerState>) {
    pause_phase(
        if closed {
            Phase::CloseTail
        } else {
            Phase::OpenTail
        },
        uri,
        owner,
        false,
    )
    .await;
}
pub(in crate::server) async fn pause_publication(
    uri: &Url,
    owner: &Arc<ServerState>,
    claimed: bool,
) {
    pause_phase(Phase::Publication, uri, owner, claimed).await;
}
pub(in crate::server) async fn pause_close_importers(uri: &Url, owner: &Arc<ServerState>) {
    pause_phase(Phase::CloseImporters, uri, owner, false).await;
}

fn fixture() -> (Value, Value) {
    let case = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/differential/lsp-history/code-lens-declarations-7086/case.json"
    ));
    let expected = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/differential/lsp-history/code-lens-declarations-7086/expected.json"
    ));
    (
        serde_json::from_str(case).unwrap(),
        serde_json::from_str(expected).unwrap(),
    )
}
// The new registered pair supplies the native held-event controls; the
// original7086 fixture above continues to own the original response tests.
fn readiness_events() -> Value {
    serde_json::from_str(include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/../../tests/_fixtures/differential/lsp/document-preparation-readiness/readiness-events.json"))).unwrap()
}
fn readiness_fixture() -> (Value, Value) {
    let data: Value = serde_json::from_str(include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/differential/lsp/document-preparation-readiness/case.json"
    )))
    .unwrap();
    let initial = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/differential/lsp/document-preparation-readiness/App.vue.txt"
    ));
    let changed = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/differential/lsp/document-preparation-readiness/Changed.vue.txt"
    ));
    let expected: Value = serde_json::from_str(include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/../../tests/_fixtures/differential/lsp/document-preparation-readiness/response.expected.json"))).unwrap();
    let events = readiness_events();
    assert_eq!(data["id"], "lsp/regression/document-preparation-readiness");
    assert_eq!(data["method"], events["method"]);
    assert_eq!(data["files"][0]["source"], "App.vue.txt");
    assert_eq!(data["files"][0]["runtimePath"], "App.vue");
    assert_eq!(data["files"][1]["source"], "Changed.vue.txt");
    assert_eq!(data["files"][1]["runtimePath"], "Changed.vue");
    assert_eq!(data["expected"]["source"], "response.expected.json");
    assert_eq!(
        data["readinessControl"]["nativeExecutor"],
        "crates/vize_maestro/src/server/document_readiness/tests/milestones.rs"
    );
    assert_eq!(
        data["readinessControl"]["events"],
        "protocol/readiness-events.json"
    );
    assert_eq!(events["initialSource"], "App.vue.txt");
    assert_eq!(events["changedSource"], "Changed.vue.txt");
    assert_eq!(events["initialVersion"], 1);
    assert_eq!(events["changeVersion"], 2);
    assert_eq!(events["reopenVersion"], 1);
    let case = json!({"files":{"App.vue":initial},"initializationOptions":data["initializationOptions"],
        "steps":[{"open":"App.vue"},{"request":events["method"]},{"version":events["changeVersion"],"contentChanges":[{"text":changed}]}]});
    (
        case,
        json!([{"step":1,"result":expected},{"step":3,"result":events["changedExpected"]}]),
    )
}
fn initialize(transport: &mut Transport, root: &std::path::Path, options: Value) {
    transport.send(json!({"jsonrpc":"2.0","id":1,"method":"initialize","params":{
        "capabilities":{},"rootUri":Url::from_directory_path(root).unwrap(),"initializationOptions":options
    }}));
    transport.until(|transport| transport.response(1).is_some());
    assert!(transport.response(1).unwrap().get("error").is_none());
    transport.send(json!({"jsonrpc":"2.0","method":"initialized","params":{}}));
}
fn open(transport: &Transport, uri: &Url, source: &Value, version: i32) {
    transport.send(
        json!({"jsonrpc":"2.0","method":"textDocument/didOpen","params":{
            "textDocument":{"uri":uri,"languageId":"vue","version":version,"text":source}
        }}),
    );
}
fn lens(transport: &Transport, uri: &Url, id: i64) {
    transport.send(json!({"jsonrpc":"2.0","id":id,"method":"textDocument/codeLens","params":{"textDocument":{"uri":uri}}}));
}
fn result(transport: &mut Transport, id: i64) -> Value {
    transport.until(|transport| transport.response(id).is_some());
    let response = transport.response(id).unwrap();
    assert!(response.get("error").is_none(), "{response}");
    response["result"].clone()
}

#[test]
fn real_transport_7086_waits_for_admitted_publication_without_blocking_other_documents_or_cancellation()
 {
    let (case, expected) = fixture();
    for tracked in [false, true] {
        let root = tempfile::tempdir().unwrap();
        let uri = Url::from_file_path(root.path().join("App.vue")).unwrap();
        std::fs::write(
            root.path().join("App.vue"),
            case["files"]["App.vue"].as_str().unwrap(),
        )
        .unwrap();
        let mut transport = Transport::new(tracked);
        initialize(
            &mut transport,
            root.path(),
            case["initializationOptions"].clone(),
        );
        let held = hold(&uri, false);
        open(&transport, &uri, &case["files"]["App.vue"], 1);
        transport.until(|_| held.entered.lock().is_some());
        let owner = held.entered.lock().as_ref().unwrap().clone();
        assert_eq!(owner.documents.version(&uri), Some(1));
        assert_eq!(
            owner
                .documents
                .text_snapshot(&uri)
                .as_deref()
                .map(String::as_str),
            case["files"]["App.vue"].as_str()
        );
        assert!(
            owner
                .binding_occurrence_facts(&uri, case["files"]["App.vue"].as_str().unwrap())
                .is_none()
        );
        let reads = transport.readiness.reads.load(Ordering::SeqCst);
        lens(&transport, &uri, 2);
        if !tracked {
            // Negative control reproduces the retained first native difference
            // through the original ungated transport with the same fixture.
            assert_eq!(result(&mut transport, 2), Value::Null);
            held.release.send(()).unwrap();
            continue;
        }
        transport.until(|transport| transport.readiness.reads.load(Ordering::SeqCst) > reads);
        assert!(transport.response(2).is_none());
        let other = Url::from_file_path(root.path().join("Unopened.vue")).unwrap();
        lens(&transport, &other, 3);
        assert_eq!(result(&mut transport, 3), Value::Null);
        assert!(transport.response(2).is_none());
        transport.send(json!({"jsonrpc":"2.0","method":"$/cancelRequest","params":{"id":2}}));
        transport.until(|transport| transport.response(2).is_some());
        assert_eq!(transport.response(2).unwrap()["error"]["code"], -32800);
        let reads = transport.readiness.reads.load(Ordering::SeqCst);
        lens(&transport, &uri, 4);
        transport.until(|transport| transport.readiness.reads.load(Ordering::SeqCst) > reads);
        assert!(transport.response(4).is_none());
        held.release.send(()).unwrap();
        assert_eq!(result(&mut transport, 4), expected[0]["result"]);
        transport.send(json!({"jsonrpc":"2.0","method":"textDocument/didChange","params":{
            "textDocument":{"uri":uri,"version":2},"contentChanges":case["steps"][2]["contentChanges"]
        }}));
        lens(&transport, &uri, 5);
        assert_eq!(result(&mut transport, 5), expected[1]["result"]);
        assert!(!transport.state.has_corsa_bridge());
        assert!(!owner.has_corsa_bridge());
    }
}

#[test]
fn real_transport_close_then_same_version_reopen_preserves_the_new_live_generation() {
    let (case, expected) = fixture();
    let root = tempfile::tempdir().unwrap();
    let uri = Url::from_file_path(root.path().join("App.vue")).unwrap();
    let original = &case["files"]["App.vue"];
    let changed = &case["steps"][2]["contentChanges"][0]["text"];
    std::fs::write(root.path().join("App.vue"), original.as_str().unwrap()).unwrap();
    let mut transport = Transport::new(true);
    initialize(
        &mut transport,
        root.path(),
        case["initializationOptions"].clone(),
    );
    open(&transport, &uri, original, 1);
    lens(&transport, &uri, 2);
    assert_eq!(result(&mut transport, 2), expected[0]["result"]);
    let held = hold(&uri, true);
    transport.send(json!({"jsonrpc":"2.0","method":"textDocument/didClose","params":{"textDocument":{"uri":uri}}}));
    transport.until(|_| held.entered.lock().is_some());
    let owner = held.entered.lock().as_ref().unwrap().clone();
    assert_eq!(owner.documents.version(&uri), None);
    assert_eq!(owner.documents.text_snapshot(&uri), None);
    let old = transport
        .readiness
        .current
        .lock()
        .get(&uri)
        .unwrap()
        .clone();
    open(&transport, &uri, changed, 1);
    let reads = transport.readiness.reads.load(Ordering::SeqCst);
    lens(&transport, &uri, 3);
    transport.until(|transport| transport.readiness.reads.load(Ordering::SeqCst) > reads);
    assert!(transport.response(3).is_none());
    let new = transport
        .readiness
        .current
        .lock()
        .get(&uri)
        .unwrap()
        .clone();
    assert!(!Arc::ptr_eq(&old, &new));
    assert_eq!(
        owner.documents.version(&uri),
        None,
        "reopen overtook held close"
    );
    assert_eq!(owner.documents.text_snapshot(&uri), None);
    held.release.send(()).unwrap();
    assert_eq!(result(&mut transport, 3), expected[1]["result"]);
    let current = transport
        .readiness
        .current
        .lock()
        .get(&uri)
        .unwrap()
        .clone();
    assert!(
        Arc::ptr_eq(&new, &current),
        "old close completion erased the enqueued reopen generation"
    );
    assert_eq!(owner.documents.version(&uri), Some(1));
    assert_eq!(
        owner.documents.text_snapshot(&uri).unwrap().as_str(),
        changed.as_str().unwrap()
    );
    transport.send(json!({"jsonrpc":"2.0","method":"textDocument/didClose","params":{"textDocument":{"uri":uri}}}));
    transport.until(|transport| transport.readiness.current.lock().get(&uri).is_none());
    assert_eq!(owner.documents.version(&uri), None);
    assert_eq!(owner.documents.text_snapshot(&uri), None);
}

#[test]
fn abandoned_or_superseded_preparation_refuses_instead_of_hanging_or_reusing_a_client_version() {
    use futures::{Future, task::noop_waker_ref};
    let readiness = SharedReadiness::default();
    let uri = Url::parse("file:///generation.vue").unwrap();
    let (_, old) = readiness.begin(uri.clone(), false);
    let mut read = Box::pin(readiness.before_read(&uri));
    let mut context = Context::from_waker(noop_waker_ref());
    assert!(matches!(read.as_mut().poll(&mut context), Poll::Pending));
    let (_, new) = readiness.begin(uri.clone(), false);
    old.scope(true)
        .prepared(&crate::document::DocumentStore::new());
    drop(old);
    assert!(
        matches!(crate::runtime::block_on(read), Err(error) if error == Error::content_modified())
    );
    new.scope(true)
        .prepared(&crate::document::DocumentStore::new());
    drop(new);
    let stamp = crate::runtime::block_on(readiness.before_read(&uri)).unwrap();
    let (_, abandoned) = readiness.begin(uri.clone(), false);
    drop(abandoned);
    assert_eq!(stamp.check(), Err(Error::content_modified()));
    assert!(
        matches!(crate::runtime::block_on(readiness.before_read(&uri)), Err(error) if error == Error::content_modified())
    );
}
