//! Protocol 7's selected-files ABI is independent of the SDK snapshot dialect.

use super::{ApiClient, DiagnosticPhase, String, Value, block_on, json, read};
use corsa::jsonrpc::{RawMessage, read_frame, write_frame};
use std::{
    io::{BufReader, BufWriter},
    os::unix::net::UnixListener,
    time::Duration,
};

const FILE: &str = "/workspace/Ünicode #.ts";
const URI: &str = "file:///workspace/%C3%9Cnicode%20%23.ts";
const SNAPSHOT: &str = "n0000000000000001";
const PROJECT: &str = "p./workspace/tsconfig.json";

#[test]
fn validated_protocol7_selects_one_file_without_lending_project_wide_results() {
    for foreign in [false, true] {
        let directory = tempfile::tempdir().unwrap();
        let socket = directory.path().join("protocol7.sock");
        let listener = UnixListener::bind(&socket).unwrap();
        let fixture: Value = serde_json::from_str(include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/differential/typechecker/snapshot-source-text/protocol7-unicode.json"
        )))
        .unwrap();
        let worker = start_peer(listener, fixture, foreign);
        let client = block_on(ApiClient::connect_pipe(&socket)).unwrap();
        let snapshot = block_on(client.update_snapshot(Default::default())).unwrap();
        assert_ne!(
            client.dialect(),
            Some(corsa::api::ApiDialect::DerivedSnapshots)
        );
        let result = read(&client, &snapshot, snapshot.projects.first().unwrap(), URI);
        block_on(snapshot.release()).unwrap();
        block_on(client.close()).unwrap();
        let methods = worker.join().unwrap();
        assert_eq!(
            methods.iter().map(String::as_str).collect::<Vec<_>>(),
            [
                "initialize",
                "updateSnapshot",
                "getSourceFile",
                "getSyntacticDiagnostics",
                "getSemanticDiagnostics",
                "getSuggestionDiagnostics",
                "release"
            ]
        );
        if foreign {
            assert!(
                result.is_err(),
                "a foreign file must invalidate the entire result"
            );
        } else {
            let rows = result.unwrap().unwrap();
            assert_eq!(rows.len(), 2);
            assert_eq!(rows[0].phase, DiagnosticPhase::Syntactic);
            assert_eq!(rows[1].phase, DiagnosticPhase::Semantic);
        }
    }
}

fn start_peer(
    listener: UnixListener,
    fixture: Value,
    foreign: bool,
) -> std::thread::JoinHandle<Vec<String>> {
    std::thread::spawn(move || {
        let (stream, _) = listener.accept().unwrap();
        stream
            .set_read_timeout(Some(Duration::from_secs(10)))
            .unwrap();
        stream
            .set_write_timeout(Some(Duration::from_secs(10)))
            .unwrap();
        let mut reader = BufReader::new(stream.try_clone().unwrap());
        let mut writer = BufWriter::new(stream);
        let mut methods = Vec::<String>::new();
        loop {
            let bytes = read_frame(&mut reader).unwrap();
            let message: RawMessage = serde_json::from_slice(&bytes).unwrap();
            let method = message.method.as_deref().unwrap();
            let params = message.params.clone().unwrap_or(Value::Null);
            methods.push(method.into());
            if method == "getSourceFile" {
                assert_eq!(
                    params,
                    json!({"snapshot":SNAPSHOT,"project":PROJECT,"file":FILE})
                );
            } else if method.starts_with("get") {
                assert_eq!(
                    params,
                    json!({"snapshot":SNAPSHOT,"project":PROJECT,"files":[FILE]})
                );
            }
            let response = match method {
                "initialize" => {
                    json!({"useCaseSensitiveFileNames":true,"currentDirectory":"/workspace"})
                }
                "updateSnapshot" => json!({"snapshot":SNAPSHOT,"projects":[{
                        "id":PROJECT,"configFileName":"/workspace/tsconfig.json",
                        "compilerOptions":{},"rootFiles":[FILE]
                    }],"changes":{"changedProjects":{},"removedProjects":[]}}),
                "getSourceFile" => json!({"data":fixture["base64"]}),
                "getSyntacticDiagnostics" => json!([{"fileName":FILE,"pos":0,"end":1,
                        "code":1434,"category":1,"text":"owned syntax"}]),
                "getSemanticDiagnostics" => {
                    json!([{"fileName":if foreign {"/workspace/other.ts"} else {FILE},
                        "pos":0,"end":1,"code":2322,"category":1,"text":"owned semantic"}])
                }
                "getSuggestionDiagnostics" => json!([]),
                "release" => Value::Null,
                _ => panic!("unexpected protocol7 RPC {method}"),
            };
            write_frame(
                &mut writer,
                &serde_json::to_vec(&RawMessage::response(message.id.unwrap(), response)).unwrap(),
            )
            .unwrap();
            if method == "release" {
                break;
            }
        }
        methods
    })
}
