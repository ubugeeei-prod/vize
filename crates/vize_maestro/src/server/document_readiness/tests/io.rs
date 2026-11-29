//! Actual tower-lsp byte transport; barriers, never time, determine ordering.
use super::super::super::{MaestroServer, ServerState, build_lsp_service, with_document_readiness};
use futures::{
    FutureExt,
    future::{BoxFuture, poll_fn},
    io::{AsyncRead, AsyncWrite},
};
use parking_lot::Mutex;
use serde_json::Value;
use std::{
    collections::VecDeque,
    io,
    pin::Pin,
    sync::Arc,
    task::{Context, Poll, Waker},
    time::Duration,
};
use tower_lsp::Server;

struct InputState {
    bytes: VecDeque<u8>,
    waker: Option<Waker>,
}
struct Input(Arc<Mutex<InputState>>);
impl AsyncRead for Input {
    fn poll_read(
        self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        bytes: &mut [u8],
    ) -> Poll<io::Result<usize>> {
        if bytes.is_empty() {
            return Poll::Ready(Ok(0));
        }
        let mut state = self.0.lock();
        if state.bytes.is_empty() {
            state.waker = Some(cx.waker().clone());
            return Poll::Pending;
        }
        let count = bytes.len().min(state.bytes.len());
        for byte in &mut bytes[..count] {
            *byte = state.bytes.pop_front().unwrap();
        }
        Poll::Ready(Ok(count))
    }
}
struct Output(Arc<Mutex<Vec<u8>>>);
impl AsyncWrite for Output {
    fn poll_write(
        self: Pin<&mut Self>,
        _: &mut Context<'_>,
        bytes: &[u8],
    ) -> Poll<io::Result<usize>> {
        self.0.lock().extend_from_slice(bytes);
        Poll::Ready(Ok(bytes.len()))
    }
    fn poll_flush(self: Pin<&mut Self>, _: &mut Context<'_>) -> Poll<io::Result<()>> {
        Poll::Ready(Ok(()))
    }
    fn poll_close(self: Pin<&mut Self>, _: &mut Context<'_>) -> Poll<io::Result<()>> {
        Poll::Ready(Ok(()))
    }
}

pub(super) struct Transport {
    future: BoxFuture<'static, ()>,
    extra: Option<BoxFuture<'static, ()>>,
    pub(super) extra_finished: bool,
    pub(super) server: Arc<MaestroServer>,
    input: Arc<Mutex<InputState>>,
    output: Arc<Mutex<Vec<u8>>>,
    pub(super) state: Arc<ServerState>,
    pub(super) readiness: super::super::SharedReadiness,
    answered: Vec<Value>,
    sent: Mutex<Vec<Value>>,
    phase: Option<(&'static str, usize)>,
    _configuration: Option<super::super::super::ConfigurationWatchTransportLease>,
    #[cfg(feature = "experimental-source-navigation")]
    _module: Option<super::super::super::ModuleLinkTerminationLease>,
}

impl Transport {
    pub(super) fn new(tracked: bool) -> Self {
        let (service, socket) = build_lsp_service();
        let state = service.inner().state.clone();
        let readiness = service.inner().document_readiness.clone();
        let server = Arc::new(service.inner().with_project_state(state.clone()));
        let configuration = service.inner().configuration_watch_transport_lease();
        #[cfg(feature = "experimental-source-navigation")]
        let module = service.inner().module_link_transport_lease();
        let input = Arc::new(Mutex::new(InputState {
            bytes: VecDeque::new(),
            waker: None,
        }));
        let output = Arc::new(Mutex::new(Vec::new()));
        let read = Input(input.clone());
        #[cfg(feature = "experimental-source-navigation")]
        let read = super::super::super::ModuleLinkInput::new(
            read,
            service.inner().module_link_transport_lease(),
        );
        let write = Output(output.clone());
        let future = if tracked {
            Server::new(read, write, socket)
                .serve(with_document_readiness(service))
                .boxed()
        } else {
            Server::new(read, write, socket).serve(service).boxed()
        };
        Self {
            future,
            extra: None,
            extra_finished: false,
            server,
            input,
            output,
            state,
            readiness,
            answered: Vec::new(),
            sent: Mutex::new(Vec::new()),
            phase: None,
            _configuration: configuration,
            #[cfg(feature = "experimental-source-navigation")]
            _module: module,
        }
    }
    pub(super) fn start(&mut self, future: BoxFuture<'static, ()>) {
        assert!(self.extra.is_none());
        self.extra_finished = false;
        self.extra = Some(future);
    }
    pub(super) fn send(&self, value: Value) {
        let body = serde_json::to_vec(&value).unwrap();
        self.sent.lock().push(value);
        let header = vize_l0::cstr!("Content-Length: {}\r\n\r\n", body.len());
        let wake = {
            let mut input = self.input.lock();
            input.bytes.extend(header.bytes());
            input.bytes.extend(body);
            input.waker.take()
        };
        if let Some(wake) = wake {
            wake.wake();
        }
    }
    pub(super) fn messages(&self) -> Vec<Value> {
        let output = self.output.lock();
        let mut bytes = output.as_slice();
        let mut values = Vec::new();
        while let Some(end) = bytes.windows(4).position(|part| part == b"\r\n\r\n") {
            let header = std::str::from_utf8(&bytes[..end]).unwrap();
            let count: usize = header
                .strip_prefix("Content-Length: ")
                .unwrap()
                .parse()
                .unwrap();
            if bytes.len() < end + 4 + count {
                break;
            }
            values.push(serde_json::from_slice(&bytes[end + 4..end + 4 + count]).unwrap());
            bytes = &bytes[end + 4 + count..];
        }
        values
    }
    pub(super) fn response(&self, id: i64) -> Option<Value> {
        self.messages()
            .into_iter()
            .find(|value| value["id"] == id && value.get("method").is_none())
    }
    fn answer_client_requests(&mut self) {
        for message in self.messages() {
            if message.get("method").is_none()
                || message.get("id").is_none()
                || self.answered.contains(&message["id"])
            {
                continue;
            }
            let result = match message["method"].as_str() {
                Some("workspace/configuration") => Value::Array(
                    message["params"]["items"]
                        .as_array()
                        .unwrap()
                        .iter()
                        .map(|_| Value::Null)
                        .collect(),
                ),
                Some("workspace/workspaceFolders") => serde_json::json!([]),
                _ => Value::Null,
            };
            self.answered.push(message["id"].clone());
            self.send(serde_json::json!({"jsonrpc":"2.0","id":message["id"],"result":result}));
        }
    }
    pub(super) fn phase(&mut self, phase: &'static str, baseline_reads: usize) {
        self.phase = Some((phase, baseline_reads));
    }
    fn report_failure(&self) {
        let Some((phase, baseline_reads)) = self.phase else {
            return;
        };
        let producers: Vec<_> = self
            .readiness
            .current
            .lock()
            .iter()
            .map(|(uri, generation)| {
                serde_json::json!({
                    "uri": uri,
                    "prepared": generation.completion.peek().map(Option::is_some),
                    "finished": generation.finished.load(std::sync::atomic::Ordering::SeqCst)
                })
            })
            .collect();
        let reads = self
            .readiness
            .reads
            .load(std::sync::atomic::Ordering::SeqCst);
        eprintln!(
            "{}",
            serde_json::json!({
                "schema": "vize.lsp.controlled-transport.failure",
                "version": 1,
                "phase": phase,
                "baselineReadEntries": baseline_reads,
                "currentReadEntries": reads,
                "readEntryDelta": reads.saturating_sub(baseline_reads),
                "producers": producers,
                "sent": self.sent.lock().clone(),
                "received": self.messages()
            })
        );
    }
    pub(super) fn until(&mut self, condition: impl Fn(&Self) -> bool) {
        crate::runtime::block_on(async {
            let outcome = crate::runtime::timeout(
                Duration::from_secs(10),
                poll_fn(|cx| {
                    if let Some(extra) = &mut self.extra
                        && std::future::Future::poll(extra.as_mut(), cx).is_ready()
                    {
                        self.extra = None;
                        self.extra_finished = true;
                    }
                    assert!(
                        std::future::Future::poll(self.future.as_mut(), cx).is_pending(),
                        "transport ended before the controlled boundary"
                    );
                    self.answer_client_requests();
                    if condition(self) {
                        Poll::Ready(())
                    } else {
                        Poll::Pending
                    }
                }),
            )
            .await;
            if outcome.is_err() {
                self.report_failure();
            }
            outcome.expect("controlled transport made no progress");
        });
    }
}
