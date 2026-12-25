//! ACK-to-EOF capability bound to the complete native image and initialize result.
//!
//! Data contract retained from the independently owned #9239 shutdown repair;
//! no SDK/package migration or process-observer dependency is needed here.

use corsa_lsp::LspClient;
use lsp_types::request::Shutdown;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    fs::File,
    io::{self, Read},
    path::Path,
};

mod beta_contract;
mod completion;
mod mapper_contract;
mod typescript_71_contract;

const BETA_LINUX_X64: &str = "a183b1956edbe7e7d98f2249858eedf2d8a9790809cc4909db1276e202faaa70";
const BETA_DARWIN_ARM64: &str = "29f5eb8daa5c8cf6ef1c0cb79fbcf47c0cfdf26edabdf148bb779d0b2d56cebc";
const LINUX_X64: &str = "4f2de678286401759b3fb4475bafe35b8f32b4b3a07d92642bbf37eadc9b34a4";
const MAPPER_LINUX_X64: &str = "77dd575e73107c00cc95cbccc3764ab7210089b5634f75e219b61632bd5d230b";
const DARWIN_ARM64: &str = "a82f731365ad69d5c4c15f5e18fba4584bf3b7b839960172a76c3462b5114bf2";
const TYPESCRIPT_712_LINUX_X64: &str =
    "f76823e3c40a8aa7536129bb806afdc6d5c4ecde6d59cf5f275940ad5bc9176f";
const TYPESCRIPT_712_DARWIN_ARM64: &str =
    "e3da09cd5f0df936cc6d15af4ec891be4cddcfe1787d4657afd576847cf45d29";

pub(super) fn eof_capability(executable: &Path, initialized: &Value) -> bool {
    if *initialized != known_contract()
        && *initialized != mapper_contract::initialize()
        && *initialized != beta_contract::initialize()
        && *initialized != typescript_71_contract::initialize()
    {
        return false;
    }
    let Ok(digest) = File::open(executable).and_then(image_digest) else {
        return false;
    };
    let digest: vize_shared_lib::String = digest
        .iter()
        .map(|byte| vize_shared_lib::cstr!("{byte:02x}"))
        .collect();
    known_provider_pair(digest.as_str(), initialized)
}

fn image_digest(mut image: impl Read) -> io::Result<[u8; 32]> {
    let mut hasher = Sha256::new();
    let mut buffer = [0_u8; 64 * 1024];
    loop {
        match image.read(&mut buffer) {
            Ok(0) => return Ok(hasher.finalize().into()),
            Ok(count) => hasher.update(buffer.get(..count).ok_or(io::ErrorKind::InvalidData)?),
            Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
            Err(error) => return Err(error),
        }
    }
}

pub(super) async fn close(client: &LspClient, shutdown_to_eof: bool) -> corsa_lsp::Result<()> {
    if !shutdown_to_eof {
        return client.graceful_close().await;
    }
    // EditorLspSession is a non-cloneable owner: shutdown, discard and Drop
    // converge on its closed latch, and only shutdown sends this request. SDK
    // clones are private responders/overlays and cannot initiate another one.
    // A fresh subscription therefore has no earlier Shutdown to mistake for
    // this one. The SDK does not expose numeric request IDs; this is temporal
    // single-owner correlation, not an independent numeric-ID proof.
    let events = client.subscribe();
    // Native queues its null ACK before the dispatcher's final Info log. EOF
    // immediately after ACK can cancel that log's queue write into stderr.
    // Drain that producer completion before EOF, without filtering any stream.
    let acknowledged = client.request_without_params::<Shutdown>().await;
    let completed = acknowledged.and_then(|()| completion::drain(&events));
    // Always close/reap, preserving the first protocol/completion failure.
    let closed = client.close().await;
    completed.and(closed)
}

fn known_provider_pair(digest: &str, initialized: &Value) -> bool {
    // Image and complete response are inseparable: neither provider may borrow
    // the other image's independently observed lifecycle contract.
    match digest {
        LINUX_X64 | DARWIN_ARM64 => *initialized == known_contract(),
        MAPPER_LINUX_X64 => *initialized == mapper_contract::initialize(),
        BETA_LINUX_X64 | BETA_DARWIN_ARM64 => *initialized == beta_contract::initialize(),
        TYPESCRIPT_712_LINUX_X64 | TYPESCRIPT_712_DARWIN_ARM64 => {
            *initialized == typescript_71_contract::initialize()
        }
        _ => false,
    }
}

fn known_contract() -> Value {
    serde_json::json!({
        "capabilities": {
            "_vs_onAutoInsertProvider": {
                "_vs_triggerCharacters": [
                    ">"
                ]
            },
            "_vs_referencesProvider": true,
            "callHierarchyProvider": true,
            "codeActionProvider": {
                "codeActionKinds": [
                    "quickfix",
                    "source.organizeImports",
                    "source.removeUnusedImports",
                    "source.sortImports",
                    "source.fixAll"
                ]
            },
            "codeLensProvider": {
                "resolveProvider": true
            },
            "completionProvider": {
                "completionItem": {
                    "labelDetailsSupport": true
                },
                "resolveProvider": true,
                "triggerCharacters": [
                    ".",
                    "\"",
                    "'",
                    "`",
                    "/",
                    "@",
                    "<",
                    "#",
                    " ",
                    "*"
                ]
            },
            "definitionProvider": true,
            "diagnosticProvider": {
                "identifier": "typescript",
                "interFileDependencies": true,
                "workspaceDiagnostics": false
            },
            "documentFormattingProvider": true,
            "documentHighlightProvider": true,
            "documentOnTypeFormattingProvider": {
                "firstTriggerCharacter": "{",
                "moreTriggerCharacter": [
                    "}",
                    ";",
                    "\n"
                ]
            },
            "documentRangeFormattingProvider": true,
            "documentSymbolProvider": true,
            "experimental": {
                "customMultiDocumentHighlightProvider": true,
                "customSourceDefinitionProvider": true
            },
            "foldingRangeProvider": true,
            "hoverProvider": true,
            "implementationProvider": true,
            "inlayHintProvider": true,
            "linkedEditingRangeProvider": true,
            "positionEncoding": "utf-16",
            "referencesProvider": true,
            "renameProvider": {
                "prepareProvider": true
            },
            "selectionRangeProvider": true,
            "semanticTokensProvider": {
                "full": true,
                "legend": {
                    "tokenModifiers": [],
                    "tokenTypes": []
                },
                "range": true
            },
            "signatureHelpProvider": {
                "retriggerCharacters": [
                    ")"
                ],
                "triggerCharacters": [
                    "(",
                    ",",
                    "<"
                ]
            },
            "textDocumentSync": {
                "change": 2,
                "openClose": true,
                "save": true
            },
            "typeDefinitionProvider": true,
            "workspace": {
                "fileOperations": {
                    "willRename": {
                        "filters": [
                            {
                                "pattern": {
                                    "glob": "**/*.{ts,tsx,js,jsx,cts,cjs,mts,mjs,json}"
                                },
                                "scheme": "file"
                            }
                        ]
                    }
                }
            },
            "workspaceSymbolProvider": true
        },
        "serverInfo": {
            "name": "typescript-go",
            "version": "7.0.2"
        }
    })
}

#[cfg(test)]
mod tests;
