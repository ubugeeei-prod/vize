//! Framed peers exercise both SDK-cached handles and the legacy numeric retry.

use super::super::{ApiClient, String, Value, block_on, json, read};
use super::{HANDLE_REFUSAL, HANDLE_REFUSAL_ALTERNATE};
use corsa::jsonrpc::{RawMessage, read_frame, write_frame};
use std::{
    io::{BufReader, BufWriter},
    os::unix::net::UnixListener,
    time::Duration,
};

const SNAPSHOT: &str = "n0000000000000001";
const PROJECT: &str = "p./workspace/tsconfig.json";

#[test]
fn numeric_lifetime_retry_preserves_owned_source_kinds_and_rejects_foreign_metadata() {
    let input: Value = serde_json::from_str(include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/differential/typechecker/native-project-lifetime-14549/input.json"
    )))
    .unwrap();
    assert_eq!(input["getSourceFileRefusal"], HANDLE_REFUSAL);
    assert_eq!(
        input["getSourceFileRefusalAlternate"],
        HANDLE_REFUSAL_ALTERNATE
    );
    assert_eq!(input["lifetimeHandle"], 41);
    let metadata: Value = serde_json::from_str(include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/../../tests/_fixtures/differential/typechecker/native-project-lifetime-14549/protocol9-rc.json"))).unwrap();
    let uri = crate::file_uri::path_to_file_uri(std::path::Path::new(
        metadata["fileName"].as_str().unwrap(),
    ));
    for mode in [
        "owned",
        "owned-alternate",
        "owned-cached",
        "foreign-cached",
        "foreign",
        "malformed",
        "unrelated",
    ] {
        let directory = tempfile::tempdir().unwrap();
        let socket = directory.path().join("lifetime.sock");
        let listener = UnixListener::bind(&socket).unwrap();
        let worker = std::thread::spawn(move || peer(listener, mode));
        let client = block_on(ApiClient::connect_pipe(&socket)).unwrap();
        let snapshot = block_on(client.update_snapshot(Default::default())).unwrap();
        let result = read(&client, &snapshot, snapshot.projects.first().unwrap(), &uri);
        block_on(snapshot.release()).unwrap();
        block_on(client.close()).unwrap();
        let methods = worker.join().unwrap();
        if mode.starts_with("owned") {
            let rows = result.unwrap().unwrap();
            assert_eq!(rows.len(), 1);
            assert_eq!(
                rows[0].diagnostic.code,
                Some(lsp_types::NumberOrString::Number(2322))
            );
            let mut expected = vec![
                "initialize",
                if mode == "owned-cached" {
                    "createSnapshot"
                } else {
                    "updateSnapshot"
                },
                "getSourceFile",
                "getDefaultProjectForFile",
            ];
            if mode != "owned-cached" {
                expected.push("getSourceFile");
            }
            expected.extend([
                "getSyntacticDiagnostics",
                "getSemanticDiagnostics",
                "getSuggestionDiagnostics",
                "release",
            ]);
            assert_eq!(methods, expected);
        } else {
            assert!(
                result.is_err(),
                "{mode} must not become a clean or unsupported result"
            );
            assert!(
                !methods
                    .iter()
                    .any(|method| method == "getSemanticDiagnostics")
            );
            assert_eq!(
                methods
                    .iter()
                    .filter(|method| *method == "getSourceFile")
                    .count(),
                1
            );
            if mode == "unrelated" {
                assert!(
                    !methods
                        .iter()
                        .any(|method| method == "getDefaultProjectForFile")
                );
            }
        }
    }
}

fn peer(listener: UnixListener, mode: &str) -> Vec<String> {
    let (stream, _) = listener.accept().unwrap();
    stream
        .set_read_timeout(Some(Duration::from_secs(10)))
        .unwrap();
    stream
        .set_write_timeout(Some(Duration::from_secs(10)))
        .unwrap();
    let mut reader = BufReader::new(stream.try_clone().unwrap());
    let mut writer = BufWriter::new(stream);
    let fixture: Value = serde_json::from_str(include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/../../tests/_fixtures/differential/typechecker/native-project-lifetime-14549/protocol9-rc.json"))).unwrap();
    let file = fixture["fileName"].as_str().unwrap();
    let mut descriptor = json!({"id":PROJECT,"configFileName":"/workspace/tsconfig.json", "compilerOptions":{},"rootFiles":[file]});
    let cached = mode.ends_with("-cached");
    let snapshot = if cached { json!(1) } else { json!(SNAPSHOT) };
    if cached {
        descriptor = serde_json::from_str(include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/differential/typechecker/native-cached-project-14936/project.json.txt"
        )))
        .unwrap();
        assert_eq!(
            fixture["text"],
            include_str!(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../../tests/_fixtures/differential/typechecker/native-cached-project-14936/source.ts.txt"
            ))
        );
    }
    let mut methods = Vec::new();
    loop {
        let message: RawMessage =
            serde_json::from_slice(&read_frame(&mut reader).unwrap()).unwrap();
        let method = message.method.as_deref().unwrap();
        let params = message.params.clone().unwrap_or(Value::Null);
        methods.push(String::from(method));
        let result = match method {
            "initialize" if cached => json!({"caseSensitivity":1,"currentDirectory":"/workspace"}),
            "createSnapshot" if cached => json!({"snapshot":snapshot,"projects":[descriptor]}),
            "initialize" => {
                json!({"useCaseSensitiveFileNames":true,"currentDirectory":"/workspace"})
            }
            "updateSnapshot" => {
                json!({"snapshot":snapshot,"projects":[descriptor], "changes":{"changedProjects":{},"removedProjects":[]}})
            }
            "getSourceFile" if params["project"].is_string() => {
                assert_eq!(
                    params,
                    json!({"snapshot":snapshot,"project":PROJECT,"file":file})
                );
                let refusal = match mode {
                    "unrelated" => "unrelated compiler failure",
                    "owned-alternate" => HANDLE_REFUSAL_ALTERNATE,
                    _ => HANDLE_REFUSAL,
                };
                let error = json!({"jsonrpc":"2.0","id":message.id,"error":{"code":-32603,"message":refusal}});
                write_frame(&mut writer, &serde_json::to_vec(&error).unwrap()).unwrap();
                continue;
            }
            "getDefaultProjectForFile" => {
                assert_eq!(params, json!({"snapshot":snapshot,"file":file}));
                let mut current = descriptor.clone();
                current["handle"] = if mode == "malformed" {
                    json!("41")
                } else {
                    json!(41)
                };
                if mode == "foreign-cached" {
                    current["parsedCommandLine"]["fileNames"] = json!(["/workspace/foreign.ts"]);
                } else if mode == "foreign" {
                    current["rootFiles"] = json!(["/workspace/foreign.ts"]);
                }
                current
            }
            "getSourceFile" => {
                assert_eq!(
                    params,
                    json!({"snapshot":snapshot,"project":41,"file":file})
                );
                json!({"data":fixture["base64"]})
            }
            "getSyntacticDiagnostics" | "getSemanticDiagnostics" | "getSuggestionDiagnostics" => {
                assert_eq!(
                    params,
                    json!({"snapshot":snapshot,"project":41,"files":[file]})
                );
                if method == "getSemanticDiagnostics" {
                    json!([{"fileName":file,"pos":0,"end":1,"code":2322,"category":1,"text":"owned semantic"}])
                } else {
                    json!([])
                }
            }
            "release" if cached => json!(true),
            "release" => Value::Null,
            _ => panic!("unexpected lifetime RPC {method}"),
        };
        write_frame(
            &mut writer,
            &serde_json::to_vec(&RawMessage::response(message.id.unwrap(), result)).unwrap(),
        )
        .unwrap();
        if method == "release" {
            break;
        }
    }
    methods
}
