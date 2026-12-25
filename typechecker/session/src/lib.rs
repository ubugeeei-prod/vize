//! # vize_typechecker_session
//!
//! Long-lived type checking: the language server and `vize check-server` keep
//! one native checker running and send it the documents an editor changes.
//! `vize check` runs without this crate.

pub mod corsa_bridge;
#[cfg(unix)]
pub mod corsa_server;
pub mod typecheck_service;

use vize_corsa::file_uri;
#[cfg(test)]
use vize_typechecker::{BatchTypeChecker, BatchTypeCheckerTrait, PackageRouteSource};
use vize_typechecker::{
    CompilerConfigurationSnapshot, CorsaError, PackageResolutionContext, PackageResolutionMode,
    PackageRoute, PackageRouteBinding, PackageRouteResolver, PackageSourceOptions, batch,
    package_route, projection, snapshot_tsconfig_compiler_options, virtual_ts,
};
pub use vize_typechecker_client::lsp_client as corsa_client;
use vize_typechecker_client::{lsp_client, session_cache as corsa_session_cache};
use vize_typechecker_generator::script_parse;

pub use corsa_bridge::{
    CorsaBridge, CorsaBridgeConfig, CorsaBridgeError, CorsaInitialVueDocument,
    CorsaInitialVueProject, CorsaMaterializedMappingKind, CorsaMaterializedSource,
    CorsaScriptVirtualDocument, CorsaScriptVirtualDocumentRequest, CorsaScriptVirtualProject,
    CorsaSourceCatalog, CorsaVueHoverDocument, CorsaVueVirtualDependency, CorsaVueVirtualDocument,
    CorsaVueVirtualDocumentOptions, CorsaVueWorkspaceRequest, DiagnosingConfiguration,
    DiagnosingSnapshot, LspCompletionItem, LspCompletionList, LspCompletionResponse,
    LspDefinitionResponse, LspDiagnostic, LspDocumentation, LspHover, LspHoverContents,
    LspLocation, LspLocationLink, LspMarkedString, LspMarkupContent, LspParameterInformation,
    LspParameterLabel, LspPosition, LspRange, LspSignatureHelp, LspSignatureInformation,
    NativeVueCheck, NativeVueError, OriginalProgramCheck, OriginalProgramError, VIRTUAL_URI_SCHEME,
    is_editor_mirror_path,
};
pub use typecheck_service::{
    SfcDiagnostic, SfcDiagnosticSeverity, SfcRelatedInfo,
    SfcTypeCheckResult as CorsaTypeCheckResult, TypeCheckService, TypeCheckServiceOptions,
};

#[cfg(unix)]
pub use corsa_server::{
    CheckParams, CheckResult as CorsaServerCheckResult, CorsaServer,
    Diagnostic as CorsaServerDiagnostic, JsonRpcError, JsonRpcRequest, JsonRpcResponse,
    ServerConfig,
};
