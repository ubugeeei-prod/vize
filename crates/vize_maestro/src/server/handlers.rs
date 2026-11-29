//! LSP protocol handler implementations.

mod completion;
mod formatting;
mod hover;
mod initialization;
mod inlay_hint;
mod linked_editing;
mod properties;
mod typed;

use tower_lsp::{
    LanguageServer,
    jsonrpc::Result,
    lsp_types::{
        CodeActionParams, CodeActionResponse, CodeLens, CodeLensParams, ColorInformation,
        ColorPresentation, ColorPresentationParams, CompletionItem, CompletionParams,
        CompletionResponse, CreateFilesParams, DeleteFilesParams, DidChangeConfigurationParams,
        DidChangeTextDocumentParams, DidChangeWatchedFilesParams, DidChangeWorkspaceFoldersParams,
        DidCloseTextDocumentParams, DidOpenTextDocumentParams, DidSaveTextDocumentParams,
        DocumentColorParams, DocumentFormattingParams, DocumentHighlight, DocumentHighlightParams,
        DocumentLink, DocumentLinkParams, DocumentOnTypeFormattingParams,
        DocumentRangeFormattingParams, DocumentSymbolParams, DocumentSymbolResponse, FoldingRange,
        FoldingRangeParams, Hover, HoverParams, InitializeParams, InitializeResult,
        InitializedParams, InlayHint, InlayHintParams, LinkedEditingRangeParams,
        LinkedEditingRanges, Location, Moniker, MonikerParams, PrepareRenameResponse,
        ReferenceParams, RenameFilesParams, RenameParams, SelectionRange, SelectionRangeParams,
        SemanticTokensParams, SemanticTokensRangeParams, SemanticTokensRangeResult,
        SemanticTokensResult, SymbolInformation, TextDocumentPositionParams, TextEdit,
        WorkspaceEdit, WorkspaceSymbolParams,
    },
};

// Test modules still construct positions and ranges through `use super::*`.
#[cfg(test)]
use tower_lsp::lsp_types::{Position, Range};

use super::MaestroServer;
use crate::ide::position_to_offset;

mod call_hierarchy;
mod navigation;
mod references;
mod rename;
mod resident_completion;
mod signature_help;
use call_hierarchy::{
    CHIncomingParams, CHIncomingResponse, CHItems, CHOutgoingParams, CHOutgoingResponse,
    CHPrepareParams,
};
use navigation::{
    DeclParams, DeclResponse, DefParams, DefResponse, ImplParams, ImplResponse, TypeDefParams,
    TypeDefResponse,
};
use signature_help::{SigHelp, SigHelpParams};

#[tower_lsp::async_trait]
impl LanguageServer for MaestroServer {
    async fn initialize(&self, params: InitializeParams) -> Result<InitializeResult> {
        self.initialize_response(params).await
    }

    async fn initialized(&self, _params: InitializedParams) {
        super::workspace_files::initialized(self).await;
    }

    async fn did_change_configuration(&self, _params: DidChangeConfigurationParams) {
        tracing::debug!(
            "Received workspace/didChangeConfiguration; VS Code restarts the server for Vize configuration changes"
        );
    }

    // Keep the per-folder configuration contexts in sync when the editor adds or removes roots mid-session (#3240).
    async fn did_change_workspace_folders(&self, params: DidChangeWorkspaceFoldersParams) {
        self.reconfigure_workspace_folders(&params.event).await;
    }

    async fn shutdown(&self) -> Result<()> {
        self.finish_shutdown().await
    }

    async fn did_open(&self, params: DidOpenTextDocumentParams) {
        self.open_document(params).await;
    }

    async fn did_change(&self, params: DidChangeTextDocumentParams) {
        let uri = params.text_document.uri;
        let version = params.text_document.version;
        self.apply_document_changes(&uri, params.content_changes, version)
            .await;
    }

    async fn did_save(&self, params: DidSaveTextDocumentParams) {
        self.prepared_observation(async {
            #[cfg(feature = "native")]
            {
                self.state.observe_configuration_retry_trigger();
                // A save can be followed by close before the editor's watched-file
                // notification is delivered. Retire the closed-source snapshot at
                // the protocol boundary so that ordering cannot expose old disk text.
                self.state.invalidate_workspace_project_source_contents();
            }
            let server = self.for_document(&params.text_document.uri).await;
            if !super::document_readiness::current(&None) {
                return;
            }
            #[cfg(feature = "native")]
            server.state.note_corsa_document_boundary();
            let uri = params.text_document.uri;
            server.publish_saved_diagnostics(&uri).await;
        })
        .await;
    }

    async fn did_close(&self, params: DidCloseTextDocumentParams) {
        self.close_document(params).await;
    }

    async fn hover(&self, params: HoverParams) -> Result<Option<Hover>> {
        self.prepared_request(self.hover_response(params)).await
    }

    async fn completion(&self, params: CompletionParams) -> Result<Option<CompletionResponse>> {
        let operation = async {
            let server = self.for_pos(&params.text_document_position).await;
            server.completion_response(params).await
        };
        #[cfg(test)]
        let inline_operation_bytes = std::mem::size_of_val(&operation);
        let operation = Box::pin(operation);
        #[cfg(test)]
        let pinned_handle_bytes = std::mem::size_of_val(&operation);
        let guarded = self.prepared_request(operation);
        #[cfg(test)]
        eprintln!(
            "{}",
            serde_json::json!({
                "schema": "vize.lsp.completion.readiness-future-layout",
                "version": 1,
                "inlineOperationBytes": inline_operation_bytes,
                "pinnedOperationHandleBytes": pinned_handle_bytes,
                "guardedWithPinnedOperationBytes": std::mem::size_of_val(&guarded),
                "measurement": "concrete future layout; not peak stack or runtime cause"
            })
        );
        guarded.await
    }

    async fn completion_resolve(&self, item: CompletionItem) -> Result<CompletionItem> {
        self.prepared_request(self.resolve_completion_response(item))
            .await
    }

    async fn signature_help(&self, params: SigHelpParams) -> Result<Option<SigHelp>> {
        self.prepared_request(async {
            let server = self.for_pos(&params.text_document_position_params).await;
            server
                .native_request(async { signature_help::signature_help(&server, params).await })
                .await
        })
        .await
    }

    async fn moniker(&self, params: MonikerParams) -> Result<Option<Vec<Moniker>>> {
        self.prepared_request(async {
            self.native_request(async { navigation::moniker(self, params).await })
                .await
        })
        .await
    }

    async fn goto_definition(&self, params: DefParams) -> Result<Option<DefResponse>> {
        self.prepared_request(async {
            let server = self.for_pos(&params.text_document_position_params).await;
            #[cfg(feature = "native")]
            if server.state.lsp_features().definition {
                let request = &params.text_document_position_params;
                let uri = &request.text_document.uri;
                let position = request.position;
                let stamp = server.state.corsa_request_stamp();
                if let Some(response) = server.state.cached_native_definition(uri, position, stamp)
                {
                    return server.authored_response(Ok(response));
                }
            }
            server
                .native_request(async { navigation::goto_definition(&server, params).await })
                .await
        })
        .await
    }

    async fn goto_type_definition(&self, params: TypeDefParams) -> Result<Option<TypeDefResponse>> {
        self.prepared_request(async {
            let server = self.for_pos(&params.text_document_position_params).await;
            server
                .native_request(async { navigation::goto_type_definition(&server, params).await })
                .await
        })
        .await
    }

    async fn goto_declaration(&self, params: DeclParams) -> Result<Option<DeclResponse>> {
        self.prepared_request(async {
            let server = self.for_pos(&params.text_document_position_params).await;
            server
                .native_request(async { navigation::goto_declaration(&server, params).await })
                .await
        })
        .await
    }

    async fn goto_implementation(&self, params: ImplParams) -> Result<Option<ImplResponse>> {
        self.prepared_request(async {
            let server = self.for_pos(&params.text_document_position_params).await;
            server
                .native_request(async { navigation::goto_implementation(&server, params).await })
                .await
        })
        .await
    }

    async fn prepare_call_hierarchy(&self, params: CHPrepareParams) -> Result<Option<CHItems>> {
        self.prepared_request(async {
            let server = self.for_pos(&params.text_document_position_params).await;
            server
                .workspace_native_request(|| call_hierarchy::prepare(&server, params.clone()))
                .await
        })
        .await
    }

    async fn incoming_calls(&self, params: CHIncomingParams) -> Result<Option<CHIncomingResponse>> {
        self.prepared_request(async {
            let server = self.for_document(&params.item.uri).await;
            server
                .workspace_native_request(|| call_hierarchy::incoming(&server, params.clone()))
                .await
        })
        .await
    }

    async fn outgoing_calls(&self, params: CHOutgoingParams) -> Result<Option<CHOutgoingResponse>> {
        self.prepared_request(async {
            let server = self.for_document(&params.item.uri).await;
            server
                .workspace_native_request(|| call_hierarchy::outgoing(&server, params.clone()))
                .await
        })
        .await
    }

    async fn references(&self, params: ReferenceParams) -> Result<Option<Vec<Location>>> {
        self.prepared_request(async {
            let server = self.for_pos(&params.text_document_position).await;
            #[cfg(feature = "native")]
            if server.state.lsp_features().references {
                let request = &params.text_document_position;
                let uri = &request.text_document.uri;
                let position = request.position;
                let include_declaration = params.context.include_declaration;
                let stamp = server.state.corsa_request_stamp();
                if let Some(response) =
                    server
                        .state
                        .cached_native_references(uri, position, include_declaration, stamp)
                {
                    return server.authored_response(Ok(response));
                }
            }
            server
                .workspace_native_request(|| references::references(&server, params.clone()))
                .await
        })
        .await
    }

    async fn document_highlight(
        &self,
        params: DocumentHighlightParams,
    ) -> Result<Option<Vec<DocumentHighlight>>> {
        self.prepared_request(async { self.document_highlight_request(params).await })
            .await
    }

    async fn document_symbol(
        &self,
        params: DocumentSymbolParams,
    ) -> Result<Option<DocumentSymbolResponse>> {
        self.prepared_request(async { self.document_symbol_request(params).await })
            .await
    }

    async fn code_action(&self, params: CodeActionParams) -> Result<Option<CodeActionResponse>> {
        self.prepared_request(async {
            let server = self.for_document(&params.text_document.uri).await;
            server
                .native_request(async {
                    Ok(super::code_actions::code_actions(&server, &params).await)
                })
                .await
        })
        .await
    }

    async fn prepare_rename(
        &self,
        params: TextDocumentPositionParams,
    ) -> Result<Option<PrepareRenameResponse>> {
        self.prepared_request(async {
            let server = self.for_document(&params.text_document.uri).await;
            server.cached_prepare_rename_response(params).await
        })
        .await
    }

    async fn rename(&self, params: RenameParams) -> Result<Option<WorkspaceEdit>> {
        self.prepared_request(async {
            let server = self.for_pos(&params.text_document_position).await;
            server.cached_rename_response(params).await
        })
        .await
    }

    async fn semantic_tokens_full(
        &self,
        params: SemanticTokensParams,
    ) -> Result<Option<SemanticTokensResult>> {
        self.prepared_request(async { self.semantic_tokens_full_request(params).await })
            .await
    }

    async fn semantic_tokens_range(
        &self,
        params: SemanticTokensRangeParams,
    ) -> Result<Option<SemanticTokensRangeResult>> {
        self.prepared_request(async { self.semantic_tokens_range_request(params).await })
            .await
    }

    async fn code_lens(&self, params: CodeLensParams) -> Result<Option<Vec<CodeLens>>> {
        self.prepared_request(async { self.code_lens_request(params).await })
            .await
    }

    async fn symbol(
        &self,
        params: WorkspaceSymbolParams,
    ) -> Result<Option<Vec<SymbolInformation>>> {
        self.prepared_request(async { super::workspace_symbols::search(self, &params).await })
            .await
    }

    async fn will_rename_files(&self, params: RenameFilesParams) -> Result<Option<WorkspaceEdit>> {
        self.prepared_request(async {
            super::workspace_files::will_rename_files(self, &params).await
        })
        .await
    }

    async fn did_change_watched_files(&self, params: DidChangeWatchedFilesParams) {
        #[cfg(feature = "native")]
        self.state.observe_configuration_retry_trigger();
        super::workspace_files::did_change_watched_files(self, &params).await;
    }

    async fn did_create_files(&self, params: CreateFilesParams) {
        super::workspace_files::did_create_files(self, &params).await;
    }

    async fn did_delete_files(&self, params: DeleteFilesParams) {
        super::workspace_files::did_delete_files(self, &params).await;
    }

    async fn did_rename_files(&self, params: RenameFilesParams) {
        super::workspace_files::did_rename_files(self, &params).await;
    }

    async fn document_link(&self, params: DocumentLinkParams) -> Result<Option<Vec<DocumentLink>>> {
        self.prepared_request(async { self.document_link_request(params).await })
            .await
    }

    async fn inlay_hint(&self, params: InlayHintParams) -> Result<Option<Vec<InlayHint>>> {
        self.prepared_request(async {
            let server = self.for_document(&params.text_document.uri).await;
            server
                .native_request(server.inlay_hint_request(params))
                .await
        })
        .await
    }

    /// Colour swatches for the CSS a `.vue` file authors. Rides the
    /// `document_links` flag: both decorate a literal in the authored text and
    /// make it interactive — a path you can follow, a colour you can pick.
    async fn document_color(&self, params: DocumentColorParams) -> Result<Vec<ColorInformation>> {
        self.prepared_request(async { self.document_color_request(params).await })
            .await
    }

    async fn color_presentation(
        &self,
        params: ColorPresentationParams,
    ) -> Result<Vec<ColorPresentation>> {
        self.color_presentation_request(params).await
    }

    async fn folding_range(&self, params: FoldingRangeParams) -> Result<Option<Vec<FoldingRange>>> {
        self.prepared_request(async { self.folding_range_request(params).await })
            .await
    }

    /// Expand/shrink selection over the **authored** `.vue` document.
    ///
    /// Shares the `folding_ranges` flag with `folding_range`: both are
    /// document-structure providers built from the same block layout.
    async fn selection_range(
        &self,
        params: SelectionRangeParams,
    ) -> Result<Option<Vec<SelectionRange>>> {
        self.prepared_request(async { self.selection_range_request(params).await })
            .await
    }

    /// Keep an open/close tag-name pair in sync while the user types.
    ///
    /// Shares the `rename` flag with `rename`/`prepare_rename`: linked editing
    /// is rename-as-you-type over the same authored tag names.
    async fn linked_editing_range(
        &self,
        params: LinkedEditingRangeParams,
    ) -> Result<Option<LinkedEditingRanges>> {
        self.prepared_request(async {
            let server = self.for_pos(&params.text_document_position_params).await;
            linked_editing::linked_editing_range(&server, params).await
        })
        .await
    }

    async fn formatting(&self, params: DocumentFormattingParams) -> Result<Option<Vec<TextEdit>>> {
        self.prepared_request(async {
            let server = self.for_document(&params.text_document.uri).await;
            formatting::formatting(&server, params).await
        })
        .await
    }

    /// Format only the SFC blocks the selection touches — see
    /// `server::format::range` for why this is not the whole-document edit.
    async fn range_formatting(
        &self,
        params: DocumentRangeFormattingParams,
    ) -> Result<Option<Vec<TextEdit>>> {
        self.prepared_request(async {
            let server = self.for_document(&params.text_document.uri).await;
            formatting::range_formatting(&server, params).await
        })
        .await
    }

    /// Re-indent the line being typed on — see `server::format::on_type` for
    /// why this never rewrites content.
    async fn on_type_formatting(
        &self,
        params: DocumentOnTypeFormattingParams,
    ) -> Result<Option<Vec<TextEdit>>> {
        self.prepared_request(async {
            let server = self.for_pos(&params.text_document_position).await;
            formatting::on_type_formatting(&server, params).await
        })
        .await
    }
}

#[cfg(test)]
#[expect(clippy::disallowed_methods, reason = "fixtures use std String")]
mod tests;
