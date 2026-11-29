//! Cancellation uses the native result; ingress must never discard Pending.
use super::*;
use futures::Future;
use std::{pin::Pin, sync::atomic::AtomicUsize};

type Outcome = std::result::Result<Option<Response>, u8>;
struct WakeCounter(AtomicUsize);
impl futures::task::ArcWake for WakeCounter {
    fn wake_by_ref(owner: &Arc<Self>) {
        owner.0.fetch_add(1, Ordering::SeqCst);
    }
}
struct Probe {
    receiver: Option<oneshot::Receiver<Outcome>>,
    polls: Arc<AtomicUsize>,
    calls: Arc<AtomicUsize>,
    address: Arc<AtomicUsize>,
    dropped: Arc<AtomicBool>,
}
struct PendingProbe {
    receiver: oneshot::Receiver<Outcome>,
    polls: Arc<AtomicUsize>,
    address: Arc<AtomicUsize>,
    dropped: Arc<AtomicBool>,
}
impl Future for PendingProbe {
    type Output = Outcome;
    fn poll(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Outcome> {
        assert!(
            context::empty(),
            "native cancellation must poll in an empty typed scope"
        );
        self.polls.fetch_add(1, Ordering::SeqCst);
        let address = self.as_ref().get_ref() as *const Self as usize;
        let first = self
            .address
            .compare_exchange(0, address, Ordering::SeqCst, Ordering::SeqCst);
        assert!(
            first.is_ok() || first == Err(address),
            "the pinned native future moved"
        );
        match Pin::new(&mut self.receiver).poll(cx) {
            Poll::Ready(Ok(outcome)) => Poll::Ready(outcome),
            Poll::Ready(Err(_)) => Poll::Ready(Err(99)),
            Poll::Pending => Poll::Pending,
        }
    }
}
impl Drop for PendingProbe {
    fn drop(&mut self) {
        self.dropped.store(true, Ordering::SeqCst);
    }
}
impl Service<Request> for Probe {
    type Response = Option<Response>;
    type Error = u8;
    type Future = PendingProbe;
    fn poll_ready(&mut self, _: &mut Context<'_>) -> Poll<std::result::Result<(), u8>> {
        Poll::Ready(Ok(()))
    }
    fn call(&mut self, _: Request) -> PendingProbe {
        self.calls.fetch_add(1, Ordering::SeqCst);
        PendingProbe {
            receiver: self
                .receiver
                .take()
                .expect("one native call owns the receiver"),
            polls: self.polls.clone(),
            address: self.address.clone(),
            dropped: self.dropped.clone(),
        }
    }
}
#[test]
fn eager_cancel_retains_the_same_pending_native_future_and_restores_the_poll_scope() {
    let (sender, receiver) = oneshot::channel();
    let polls = Arc::new(AtomicUsize::new(0));
    let calls = Arc::new(AtomicUsize::new(0));
    let address = Arc::new(AtomicUsize::new(0));
    let dropped = Arc::new(AtomicBool::new(false));
    let owner = SharedReadiness::default();
    let uri = Url::parse("file:///cancel-scope.vue").unwrap();
    let scope = context::Scope::Read(owner.capture_read(&uri));
    let mut service = ReadyService {
        inner: Probe {
            receiver: Some(receiver),
            polls: polls.clone(),
            calls: calls.clone(),
            address,
            dropped: dropped.clone(),
        },
        readiness: owner,
        documents: crate::document::DocumentStore::new(),
    };
    crate::runtime::block_on(context::run(
        async {
            assert!(!context::empty());
            let request = serde_json::from_value(
                json!({"jsonrpc":"2.0","method":"$/cancelRequest","params":{"id":1}}),
            )
            .unwrap();
            let mut retained = service.call(request);
            assert_eq!(calls.load(Ordering::SeqCst), 1);
            assert_eq!(polls.load(Ordering::SeqCst), 1);
            assert!(!dropped.load(Ordering::SeqCst));
            assert!(!context::empty());
            // A real later poll must install its own waker, not lose the one-shot
            // result to now_or_never or a discarded first-poll wrapper.
            let wake = Arc::new(WakeCounter(AtomicUsize::new(0)));
            {
                let waker = futures::task::waker_ref(&wake);
                let mut cx = Context::from_waker(&waker);
                assert!(matches!(retained.as_mut().poll(&mut cx), Poll::Pending));
            }
            assert!(!context::empty());
            sender.send(Err(7)).unwrap();
            assert!(
                wake.0.load(Ordering::SeqCst) > 0,
                "normal polling must replace the ingress no-op waker"
            );
            assert!(matches!(retained.await, Err(7)));
            assert!(!context::empty());
            assert_eq!(calls.load(Ordering::SeqCst), 1);
            assert!(dropped.load(Ordering::SeqCst));
        },
        Some(scope),
    ));
    assert!(context::empty());
}
#[test]
fn id_bearing_and_malformed_cancel_keep_native_refusal_without_aborting_the_target() {
    let (case, expected) = readiness_fixture();
    let root = tempfile::tempdir().unwrap();
    let uri = Url::from_file_path(root.path().join("App.vue")).unwrap();
    std::fs::write(
        root.path().join("App.vue"),
        case["files"]["App.vue"].as_str().unwrap(),
    )
    .unwrap();
    let mut t = Transport::new(true);
    initialize(&mut t, root.path(), case["initializationOptions"].clone());
    let held = hold(&uri, false);
    open(&t, &uri, &case["files"]["App.vue"], 1);
    t.until(|_| held.entered.lock().is_some());
    let before = t.readiness.reads.load(Ordering::SeqCst);
    lens(&t, &uri, 10);
    t.until(|t| t.readiness.reads.load(Ordering::SeqCst) > before);
    // Only two active tasks are held here. The id-bearing native rejection
    // may use the remaining ordinary slot; no saturated-queue shortcut is assumed.
    t.send(json!({"jsonrpc":"2.0","method":"$/cancelRequest","params":{}}));
    t.send(json!({"jsonrpc":"2.0","id":20,"method":"$/cancelRequest","params":{"id":10}}));
    t.until(|t| t.response(20).is_some());
    assert_eq!(t.response(20).unwrap()["error"]["code"], -32600);
    assert_eq!(t.response(10), None);
    t.send(json!({"jsonrpc":"2.0","method":"$/cancelRequest","params":{"id":10}}));
    t.send(json!({"jsonrpc":"2.0","method":"$/cancelRequest","params":{"id":10}}));
    t.send(json!({"jsonrpc":"2.0","method":"$/cancelRequest","params":{"id":"unknown"}}));
    t.until(|t| t.response(10).is_some());
    assert_eq!(
        t.response(10).unwrap()["error"]["code"],
        readiness_events()["cancelledCode"]
    );
    held.release.send(()).unwrap();
    lens(&t, &uri, 21);
    assert_eq!(result(&mut t, 21), expected[0]["result"]);
    assert_eq!(
        t.messages()
            .iter()
            .filter(|m| m["id"] == 10 && m.get("method").is_none())
            .count(),
        1
    );
}
