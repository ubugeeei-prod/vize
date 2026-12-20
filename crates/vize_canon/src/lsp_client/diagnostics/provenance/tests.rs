//! A real framed SDK peer records the normal provenance read's complete route.
#![expect(clippy::disallowed_macros, reason = "framed protocol fixtures")]

use crate::{corsa_bridge::DiagnosticPhase, lsp_client::CorsaProjectClient};
use corsa::{
    api::{ApiClient, ProjectSession},
    jsonrpc::{RawMessage, read_frame, write_frame},
    runtime::block_on,
};
use serde_json::{Value, json};
use std::{
    io::{BufRead, BufReader, BufWriter, Cursor, Write},
    os::unix::net::UnixListener,
    sync::mpsc,
    thread,
    time::Duration,
};

const URI: &str = "file:///workspace/a%20%23.ts";
const FILE: &str = "/workspace/a #.ts";
const SNAPSHOT: &str = "n0000000000000001";
const PROJECT: &str = "p./workspace/tsconfig.json";
const PEER_TIMEOUT: Duration = Duration::from_secs(10);

mod transport;

#[derive(Debug)]
enum PeerExitReason {
    ReleaseAcknowledged,
    ReadFailed(corsa::CorsaError),
    WriteFailed(corsa::CorsaError),
    AcknowledgmentFailed(mpsc::RecvTimeoutError),
    ReleaseFailed,
}

impl std::fmt::Display for PeerExitReason {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::ReleaseAcknowledged => f.write_str("snapshot release completed and acknowledged"),
            Self::ReadFailed(error) => write!(f, "unexpected framed-peer read failure: {error}"),
            Self::WriteFailed(error) => write!(f, "unexpected framed-peer write failure: {error}"),
            Self::AcknowledgmentFailed(error) => {
                write!(
                    f,
                    "snapshot release completion was not acknowledged: {error}"
                )
            }
            Self::ReleaseFailed => f.write_str("client acknowledged a failed snapshot release"),
        }
    }
}

#[derive(Debug)]
struct PeerExit {
    observed: Vec<Value>,
    reason: PeerExitReason,
}

fn fixture() -> Value {
    serde_json::from_str(include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/differential/typechecker/native-diagnostic-phase-11626/framed-input.json"
    )))
    .unwrap()
}

fn serve_peer(
    reader: &mut impl BufRead,
    writer: &mut impl Write,
    fixture: &Value,
    unsupported: Option<&'static str>,
    release_complete: &mpsc::Receiver<bool>,
) -> PeerExit {
    let mut observed = Vec::new();
    loop {
        let bytes = match read_frame(reader) {
            Ok(bytes) => bytes,
            Err(error) => {
                return PeerExit {
                    observed,
                    reason: PeerExitReason::ReadFailed(error),
                };
            }
        };
        let message: RawMessage = serde_json::from_slice(&bytes).unwrap();
        let method = message.method.as_deref().unwrap();
        let params = message.params.clone().unwrap_or(Value::Null);
        observed.push(serde_json::to_value(&message).unwrap());
        let refused = unsupported == Some(method)
            || matches!(method, "getDiagnosticsForFile" | "getDiagnosticsForProject");
        let response = if refused {
            serde_json::to_vec(&json!({"jsonrpc":"2.0","id":message.id,
                "error":{"code":-32601,"message":"method not found"}}))
            .unwrap()
        } else {
            let response = match method {
                "initialize" => {
                    json!({"useCaseSensitiveFileNames":true,"currentDirectory":"/workspace"})
                }
                "updateSnapshot" => json!({"snapshot":SNAPSHOT,"projects":[{
                    "id":PROJECT,"configFileName":"/workspace/tsconfig.json",
                    "compilerOptions":{},"rootFiles":[FILE]
                }],"changes":{"changedProjects":{},"removedProjects":[]}}),
                "getSyntacticDiagnostics" | "getSuggestionDiagnostics" => json!([]),
                "getSemanticDiagnostics" => fixture["warmSemantic"].clone(),
                "getSourceFile" => json!({"data":fixture["encodedSnapshotSource"]}),
                "release" => Value::Null,
                _ => panic!("unexpected normal provenance RPC {method}"),
            };
            if method.starts_with("get") {
                assert_eq!(params["snapshot"], SNAPSHOT);
                assert_eq!(params["project"], PROJECT);
                if method != "getDiagnosticsForProject" {
                    assert_eq!(params["file"], FILE);
                }
            }
            serde_json::to_vec(&RawMessage::response(message.id.unwrap(), response)).unwrap()
        };
        if let Err(error) = write_frame(writer, &response) {
            return PeerExit {
                observed,
                reason: PeerExitReason::WriteFailed(error),
            };
        }
        if refused {
            continue;
        }
        if method == "release" {
            // A snapshot release is not a connection shutdown. Keep the fixture
            // alive until its caller has observed the real release result.
            let reason = match release_complete.recv_timeout(PEER_TIMEOUT) {
                Ok(true) => PeerExitReason::ReleaseAcknowledged,
                Ok(false) => PeerExitReason::ReleaseFailed,
                Err(error) => PeerExitReason::AcknowledgmentFailed(error),
            };
            return PeerExit { observed, reason };
        }
    }
}

struct Peer {
    _root: tempfile::TempDir,
    api: ApiClient,
    release_complete: mpsc::SyncSender<bool>,
    thread: thread::JoinHandle<PeerExit>,
}

impl Peer {
    fn start() -> Self {
        Self::with_unsupported(None)
    }

    fn with_unsupported(unsupported: Option<&'static str>) -> Self {
        let root = tempfile::tempdir().unwrap();
        let pipe = root.path().join("normal-read.sock");
        let listener = UnixListener::bind(&pipe).unwrap();
        let fixture = fixture();
        let (release_complete, release_ack) = mpsc::sync_channel(1);
        let worker = thread::spawn(move || {
            let (stream, _) = listener.accept().unwrap();
            stream.set_read_timeout(Some(PEER_TIMEOUT)).unwrap();
            let mut reader =
                BufReader::new(transport::RetryInterrupted(stream.try_clone().unwrap()));
            let mut writer = BufWriter::new(stream);
            serve_peer(
                &mut reader,
                &mut writer,
                &fixture,
                unsupported,
                &release_ack,
            )
        });
        Self {
            _root: root,
            api: block_on(ApiClient::connect_pipe(&pipe)).unwrap(),
            release_complete,
            thread: worker,
        }
    }

    fn client(&self) -> CorsaProjectClient {
        let session = block_on(ProjectSession::open(
            self.api.clone(),
            "/workspace/tsconfig.json",
            None,
        ))
        .unwrap();
        let mut client = CorsaProjectClient::empty_for_test("/workspace".into());
        *client.project_session_for_test() = Some(session);
        client.session_document_uris.insert(URI.into(), URI.into());
        client
    }

    fn finish(self, client: &mut CorsaProjectClient) -> Vec<Value> {
        let session = client.project_session_for_test().take().unwrap();
        let released = block_on(session.snapshot().release());
        let acknowledged = self.release_complete.send(released.is_ok());
        drop(session);
        let closed = block_on(self.api.close());
        let peer = self.thread.join().unwrap();
        assert!(
            released.is_ok()
                && acknowledged.is_ok()
                && closed.is_ok()
                && matches!(&peer.reason, PeerExitReason::ReleaseAcknowledged),
            "snapshot_release={released:?}; acknowledgment={acknowledged:?}; client_close={closed:?}; peer_exit={}; complete_rpc_history={:#?}",
            peer.reason,
            peer.observed,
        );
        peer.observed
    }
}

#[test]
fn warm_read_view_borrows_retained_sources_and_project_metadata() {
    let peer = Peer::start();
    let mut client = peer.client();
    client.document_texts.insert(
        "file:///workspace/other.ts".into(),
        "export const large = 'retained';\n".repeat(2048).into(),
    );
    client.external_document_uris.insert(
        "file:///workspace/large-mirror.ts".into(),
        "file:///workspace/large-source.vue".into(),
    );
    client.session_document_uris.insert(URI.into(), URI.into());
    let read = client.borrow_diagnostics_read_view(URI, URI).unwrap();
    // Currentness requires pointer identity for both maps and the project.
    assert!(client.borrowed_diagnostics_read_is_current(&read));
    drop(read);
    let observed = peer.finish(&mut client);
    assert_eq!(
        observed
            .iter()
            .map(|row| row["method"].as_str().unwrap())
            .collect::<Vec<_>>(),
        ["initialize", "updateSnapshot", "release"],
    );
}

#[test]
fn warm_provenance_read_retains_phase_from_one_current_snapshot_and_exact_rpc_order() {
    let peer = Peer::start();
    let mut client = peer.client();
    let result = client.request_diagnostics_full_with_provenance(URI);
    let observed = peer.finish(&mut client);
    let fetched =
        result.expect("compiler-kind endpoints must own the warm result before LSP fallback");
    assert!(!fetched.used_cache);
    assert_eq!(fetched.diagnostics.len(), 1);
    assert_eq!(fetched.diagnostics[0].phase, DiagnosticPhase::Semantic);
    assert_eq!(client.diagnostics[URI][0].phase, DiagnosticPhase::Semantic);
    let methods = observed
        .iter()
        .map(|row| row["method"].as_str().unwrap())
        .collect::<Vec<_>>();
    assert_eq!(
        methods,
        [
            "initialize",
            "updateSnapshot",
            "getDiagnosticsForFile",
            "getDiagnosticsForProject",
            "getSourceFile",
            "getSyntacticDiagnostics",
            "getSemanticDiagnostics",
            "getSuggestionDiagnostics",
            "release"
        ]
    );
}

#[test]
fn a_rejected_current_api_owner_never_probes_compiler_kinds() {
    let peer = Peer::start();
    let mut client = peer.client();
    // This open logical world has no admitted API overlay. A phase read must
    // leave the retained snapshot unused just like every other semantic query.
    client.logical_workspace_overlays = true;
    client.materialized_project_session = true;
    client
        .document_texts
        .insert(URI.into(), "export {};".into());
    assert!(!client.can_use_api_for_uri(URI));
    let result = client.request_diagnostics_full_with_provenance(URI);
    let observed = peer.finish(&mut client);
    assert!(
        result.is_err(),
        "the mock deliberately provides no fallback LSP runtime"
    );
    assert!(client.diagnostics.is_empty());
    assert_eq!(
        observed
            .iter()
            .map(|row| row["method"].as_str().unwrap())
            .collect::<Vec<_>>(),
        ["initialize", "updateSnapshot", "release"]
    );
}

#[test]
fn an_unsupported_kind_cannot_publish_a_partial_warm_result_or_reprobe_the_api() {
    let peer = Peer::with_unsupported(Some("getSemanticDiagnostics"));
    let mut client = peer.client();
    let result = client.request_diagnostics_full_with_provenance(URI);
    let observed = peer.finish(&mut client);
    assert!(
        result.is_err(),
        "only the deliberately unavailable fallback may answer now"
    );
    assert!(client.diagnostics.is_empty());
    assert_eq!(
        observed
            .iter()
            .map(|row| row["method"].as_str().unwrap())
            .collect::<Vec<_>>(),
        [
            "initialize",
            "updateSnapshot",
            "getDiagnosticsForFile",
            "getDiagnosticsForProject",
            "getSourceFile",
            "getSyntacticDiagnostics",
            "getSemanticDiagnostics",
            "release",
        ]
    );
}

fn request_frames(requests: &[Value]) -> Vec<u8> {
    let mut bytes = Vec::new();
    for request in requests {
        write_frame(&mut bytes, &serde_json::to_vec(request).unwrap()).unwrap();
    }
    bytes
}

#[test]
fn peer_release_completion_requires_the_actual_client_acknowledgment() {
    let requests = vec![
        json!({"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}),
        json!({"jsonrpc":"2.0","id":2,"method":"updateSnapshot",
            "params":{"openProject":"/workspace/tsconfig.json"}}),
        json!({"jsonrpc":"2.0","id":3,"method":"release",
            "params":{"snapshot":SNAPSHOT}}),
    ];
    for acknowledgment in [None, Some(false), Some(true)] {
        let (complete, received) = mpsc::sync_channel(1);
        if let Some(acknowledgment) = acknowledgment {
            complete.send(acknowledgment).unwrap();
        }
        drop(complete);
        let mut replies = Vec::new();
        let peer = serve_peer(
            &mut Cursor::new(request_frames(&requests)),
            &mut replies,
            &fixture(),
            None,
            &received,
        );
        assert_eq!(peer.observed, requests);
        match acknowledgment {
            None => assert!(matches!(
                peer.reason,
                PeerExitReason::AcknowledgmentFailed(mpsc::RecvTimeoutError::Disconnected)
            )),
            Some(false) => assert!(matches!(peer.reason, PeerExitReason::ReleaseFailed)),
            Some(true) => assert!(matches!(peer.reason, PeerExitReason::ReleaseAcknowledged)),
        }
        let mut replies = Cursor::new(replies);
        for id in 1..=3 {
            let reply: Value = serde_json::from_slice(&read_frame(&mut replies).unwrap()).unwrap();
            assert_eq!(reply["id"], id);
            if id == 3 {
                assert_eq!(reply, json!({"jsonrpc":"2.0","id":3,"result":null}));
            }
        }
        assert!(read_frame(&mut replies).is_err());
    }
}

#[test]
fn an_unexpected_peer_read_failure_retains_the_complete_prior_rpc_history() {
    let requests = vec![
        json!({"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}),
        json!({"jsonrpc":"2.0","id":2,"method":"updateSnapshot",
            "params":{"openProject":"/workspace/tsconfig.json"}}),
    ];
    let (_complete, received) = mpsc::sync_channel(1);
    let peer = serve_peer(
        &mut Cursor::new(request_frames(&requests)),
        &mut Vec::new(),
        &fixture(),
        None,
        &received,
    );
    assert_eq!(peer.observed, requests);
    assert!(matches!(peer.reason, PeerExitReason::ReadFailed(_)));
}

#[test]
fn phase_evidence_requires_the_complete_unchanged_editor_packet() {
    use crate::lsp_client::PhasedDiagnostic;
    let first = PhasedDiagnostic::unknown(lsp_types::Diagnostic::default());
    let mut second = first.clone();
    second.diagnostic.range.end.character = 1;
    let mut pull = [first.clone(), second.clone()];
    let mut evidence = pull.clone();
    evidence[0].phase = DiagnosticPhase::Syntactic;
    evidence[1].phase = DiagnosticPhase::Semantic;
    super::attach_matching_phases(&mut pull, &evidence[..1]);
    assert!(pull.iter().all(|row| row.phase == DiagnosticPhase::Unknown));
    let mut different = evidence.clone();
    different[1].diagnostic.data = Some(json!({"different":true}));
    super::attach_matching_phases(&mut pull, &different);
    assert!(pull.iter().all(|row| row.phase == DiagnosticPhase::Unknown));
    super::attach_matching_phases(&mut pull, &evidence);
    assert_eq!(pull[0].diagnostic, first.diagnostic);
    assert_eq!(pull[1].diagnostic, second.diagnostic);
    assert_eq!(pull[0].phase, DiagnosticPhase::Syntactic);
    assert_eq!(pull[1].phase, DiagnosticPhase::Semantic);
}
