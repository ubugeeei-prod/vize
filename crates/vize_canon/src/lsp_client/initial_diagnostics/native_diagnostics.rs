//! Compiler-kind ABI adapter, retaining one immutable SDK lease.
//! Authority: microsoft/typescript-go@2bd066d87f5bafd315be9f40889d0a60b9e58e0b
//! internal/{api/{proto,session},ls/diagnostics,core/{compileroptions,tristate}}.go
//! (MIT, Copyright Microsoft). Only the per-file PULL union is implemented:
//! no Bind/global/options/config scope, aggregate endpoint or capability is lent.
//! The captured lease survives every RPC drain; each next RPC checks retirement.
//! The existing SINGLE worker deadline covers this read AND fallback. Text comes
//! from that same snapshot, never current disk, overlays or another snapshot.

use std::path::Path;

use super::super::PhasedDiagnostic;
use crate::corsa_bridge::DiagnosticPhase;
use corsa::{
    CorsaError,
    api::{ApiClient, ApiDialect, ManagedSnapshot, ProjectResponse},
    runtime::block_on,
};
#[cfg(test)]
use lsp_types::Diagnostic;
use serde_json::{Value, json};
use vize_l0::{FxHashMap, String, cstr};

use super::diagnostic_response::{NativeDiagnostic, SnapshotText, missing_method};
use crate::{
    corsa_bridge::native_operation,
    file_uri::{file_uri_to_path, path_to_typescript_name},
    lsp_client::editor_lsp::snapshot_source::{
        SourceTextRefusal, decode_lifetime_project_snapshot_text, decode_snapshot_text,
    },
};

mod project_handle;

enum Failure {
    Unsupported,
    Failed(String),
}

/// No mutable client access, new snapshot/project selection or state commit.
pub(in crate::lsp_client) fn read(
    client: &ApiClient,
    snapshot: &ManagedSnapshot,
    project: &ProjectResponse,
    document_uri: &str,
) -> Result<Option<Vec<PhasedDiagnostic>>, String> {
    read_for_source(client, snapshot, project, document_uri, None)
}

/// When attaching phases to an editor pull, the independently derived
/// snapshot must contain this exact generated document.
pub(in crate::lsp_client) fn read_for_source(
    client: &ApiClient,
    snapshot: &ManagedSnapshot,
    project: &ProjectResponse,
    document_uri: &str,
    expected: Option<&str>,
) -> Result<Option<Vec<PhasedDiagnostic>>, String> {
    let result = (|| {
        let path = file_uri_to_path(document_uri)
            .filter(|path| path.is_absolute())
            .ok_or(Failure::Unsupported)?;
        let file = path_to_typescript_name(&path);
        let mut project_wire = json!(project.id);
        let derived_snapshots = client.dialect() == Some(ApiDialect::DerivedSnapshots);
        let kinds = required_kinds(&project.compiler_options)?;
        // A configured API snapshot need not include every editor buffer.
        // Prove this file's source ownership before asking any compiler kind.
        let mut texts = FxHashMap::<String, SnapshotText>::default();
        let (text, protocol7) = read_snapshot_source(
            client,
            snapshot,
            project,
            &file,
            &mut project_wire,
            expected,
        )?;
        let params = json!({"snapshot":snapshot.handle,"project":project_wire,"file":file});
        texts.insert(file.clone(), text);
        // The qualified protocol-7 host uses `files` even with the session
        // snapshot dialect. Its strictly decoded owned SourceFile supplies that
        // ABI evidence; a transport handshake alone does not. The single-file
        // native-7.0 DTO stays unchanged. Never ask for all files then filter.
        let kind_params = if protocol7 || derived_snapshots || project_wire.as_u64().is_some() {
            json!({"snapshot":snapshot.handle,"project":project_wire,"files":[file]})
        } else {
            params.clone()
        };
        let mut rows = Vec::new();
        for (method, phase) in kinds {
            checkpoint()?;
            let response = block_on(client.raw_json_request(method, kind_params.clone()))
                .map_err(|error| classify(method, error))?;
            super::trace_kind(&kind_params, method, &response);
            // Native NewDiagnosticResponses(nil) serializes a successful null.
            // It is empty for THIS kind only; every remaining kind must succeed.
            if !response.is_null() {
                let diagnostics = serde_json::from_value::<Vec<NativeDiagnostic>>(response)
                    .map_err(|error| {
                        Failure::Failed(cstr!("Malformed {method} response: {error}"))
                    })?;
                if diagnostics
                    .iter()
                    .any(|row| !row.matches_dialect(derived_snapshots))
                {
                    return Err(Failure::Failed(cstr!(
                        "Malformed {method} response: beta fields on the session-snapshots dialect"
                    )));
                }
                rows.extend(diagnostics.into_iter().map(|row| (phase, row)));
            }
        }
        if rows.iter().any(|(_, row)| !row.belongs_to(&file)) {
            return Err(Failure::Failed(cstr!(
                "Native file diagnostic belongs to another source"
            )));
        }
        for name in rows.iter().flat_map(|(_, row)| row.source_names()) {
            if texts.contains_key(name) {
                continue;
            }
            texts.insert(
                name.into(),
                read_snapshot_source(client, snapshot, project, name, &mut project_wire, None)?.0,
            );
        }
        checkpoint()?;
        rows.into_iter()
            .map(|(phase, row)| {
                row.into_lsp(&file, |name| {
                    texts
                        .get(name)
                        .ok_or_else(|| cstr!("Missing native snapshot source {name}"))
                })
                .map(|diagnostic| PhasedDiagnostic { diagnostic, phase })
                .map_err(Failure::Failed)
            })
            .collect::<Result<Vec<_>, _>>()
    })();
    match result {
        Ok(rows) => Ok(Some(rows)),
        Err(Failure::Unsupported) => Ok(None),
        Err(Failure::Failed(error)) => Err(error),
    }
}

fn read_snapshot_source(
    client: &ApiClient,
    snapshot: &ManagedSnapshot,
    project: &ProjectResponse,
    name: &str,
    project_wire: &mut Value,
    expected: Option<&str>,
) -> Result<(SnapshotText, bool), Failure> {
    if !Path::new(name).is_absolute() || name.contains('\0') {
        return Err(Failure::Failed(cstr!("Invalid native source identity")));
    }
    checkpoint()?;
    let encoded = project_handle::read_source(client, snapshot, project, name, project_wire)?;
    checkpoint()?;
    let encoded = encoded.ok_or(Failure::Unsupported)?;
    let decoded = if project_wire.as_u64().is_some() {
        decode_lifetime_project_snapshot_text(&encoded, name)
    } else {
        decode_snapshot_text(&encoded, name)
    };
    let text = match decoded {
        Ok(text) => text,
        Err(SourceTextRefusal::Version) => return Err(Failure::Unsupported),
        Err(reason) => {
            return Err(Failure::Failed(cstr!(
                "Malformed native snapshot source {name}: {reason:?}"
            )));
        }
    };
    let params = json!({"snapshot":snapshot.handle,"project":project_wire,"file":name});
    if expected.is_some_and(|expected| text != expected) {
        return Err(Failure::Unsupported);
    }
    super::trace_source(&params, name, text);
    let protocol7 = encoded.as_bytes().get(..4) == Some(&(7_u32 << 24).to_le_bytes());
    SnapshotText::new(text)
        .map(|text| (text, protocol7))
        .map_err(Failure::Failed)
}

fn checkpoint() -> Result<(), Failure> {
    native_operation::checkpoint().map_err(Failure::Failed)
}

fn required_kinds(options: &Value) -> Result<Vec<(&'static str, DiagnosticPhase)>, Failure> {
    let options = options.as_object().ok_or_else(|| {
        Failure::Failed(cstr!("Native project compiler options are not an object"))
    })?;
    let mut declarations = false;
    for key in ["declaration", "composite"] {
        match options.get(key) {
            None | Some(Value::Null) | Some(Value::Bool(false)) => {}
            Some(Value::Bool(true)) => declarations = true,
            Some(_) => {
                return Err(Failure::Failed(cstr!(
                    "Invalid native {key} compiler option"
                )));
            }
        }
    }
    let mut methods = vec![
        ("getSyntacticDiagnostics", DiagnosticPhase::Syntactic),
        ("getSemanticDiagnostics", DiagnosticPhase::Semantic),
        ("getSuggestionDiagnostics", DiagnosticPhase::Suggestion),
    ];
    if declarations {
        methods.push(("getDeclarationDiagnostics", DiagnosticPhase::Declaration));
    }
    Ok(methods)
}

fn classify(method: &str, error: CorsaError) -> Failure {
    if missing_method(method, &error) {
        Failure::Unsupported
    } else {
        Failure::Failed(cstr!("Failed native {method} read: {error}"))
    }
}

#[cfg(all(test, unix))]
mod protocol7_tests;
#[cfg(test)]
mod tests;
