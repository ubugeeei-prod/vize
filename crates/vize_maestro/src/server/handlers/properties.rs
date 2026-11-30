//! Authored-document property requests retain their own project settings.

use super::MaestroServer;
use crate::ide::{DocumentHighlightService, DocumentLinkService, IdeContext};
use tower_lsp::{
    jsonrpc::Result,
    lsp_types::{
        CodeLens, CodeLensParams, ColorInformation, ColorPresentation, ColorPresentationParams,
        DocumentColorParams, DocumentHighlight, DocumentHighlightParams, DocumentLink,
        DocumentLinkParams, DocumentSymbolParams, DocumentSymbolResponse, FoldingRange,
        FoldingRangeParams, SelectionRange, SelectionRangeParams, SemanticTokensParams,
        SemanticTokensRangeParams, SemanticTokensRangeResult, SemanticTokensResult,
    },
};

impl MaestroServer {
    pub(super) async fn document_highlight_request(
        &self,
        params: DocumentHighlightParams,
    ) -> Result<Option<Vec<DocumentHighlight>>> {
        let server = self.for_pos(&params.text_document_position_params).await;
        if !server.state.lsp_features().references {
            return Ok(None);
        }

        let uri = &params.text_document_position_params.text_document.uri;
        let position = params.text_document_position_params.position;

        let Some(ctx) = IdeContext::at_position(&server.state, uri, position) else {
            return Ok(None);
        };

        let highlights = DocumentHighlightService::highlights(&ctx);
        if highlights.is_some() || !server.state.prepare_virtual_docs(uri) {
            return Ok(highlights);
        }
        Ok(DocumentHighlightService::highlights(&ctx))
    }

    pub(super) async fn document_symbol_request(
        &self,
        params: DocumentSymbolParams,
    ) -> Result<Option<DocumentSymbolResponse>> {
        let server = self.for_document(&params.text_document.uri).await;
        if !server.state.lsp_features().document_symbols {
            return Ok(None);
        }
        Ok(super::super::document_structure::document_symbols(
            &server.state,
            &params,
        ))
    }

    pub(super) async fn semantic_tokens_full_request(
        &self,
        params: SemanticTokensParams,
    ) -> Result<Option<SemanticTokensResult>> {
        let server = self.for_document(&params.text_document.uri).await;
        Ok(super::super::semantic_tokens::full(&server.state, &params))
    }

    pub(super) async fn semantic_tokens_range_request(
        &self,
        params: SemanticTokensRangeParams,
    ) -> Result<Option<SemanticTokensRangeResult>> {
        let server = self.for_document(&params.text_document.uri).await;
        Ok(super::super::semantic_tokens::range(&server.state, &params))
    }

    pub(super) async fn code_lens_request(
        &self,
        params: CodeLensParams,
    ) -> Result<Option<Vec<CodeLens>>> {
        let server = self.for_document(&params.text_document.uri).await;
        if !server.state.lsp_features().code_lens {
            return Ok(None);
        }
        let lenses = super::super::annotations::code_lens(&server.state, &params);
        if lenses.is_some() || !server.state.prepare_virtual_docs(&params.text_document.uri) {
            return Ok(lenses);
        }
        Ok(super::super::annotations::code_lens(&server.state, &params))
    }

    pub(super) async fn document_link_request(
        &self,
        params: DocumentLinkParams,
    ) -> Result<Option<Vec<DocumentLink>>> {
        let server = self.for_document(&params.text_document.uri).await;
        if !server.state.lsp_features().document_links {
            return Ok(None);
        }

        let uri = &params.text_document.uri;

        let Some(content) = server.state.documents.text_snapshot(uri) else {
            return Ok(None);
        };
        let links = DocumentLinkService::get_links(&server.state, &content, uri);

        if links.is_empty() {
            Ok(None)
        } else {
            Ok(Some(links))
        }
    }

    pub(super) async fn document_color_request(
        &self,
        params: DocumentColorParams,
    ) -> Result<Vec<ColorInformation>> {
        let server = self.for_document(&params.text_document.uri).await;
        if !server.state.lsp_features().document_links {
            return Ok(Vec::new());
        }
        Ok(super::super::annotations::document_color(
            &server.state,
            &params,
        ))
    }

    pub(super) async fn color_presentation_request(
        &self,
        params: ColorPresentationParams,
    ) -> Result<Vec<ColorPresentation>> {
        let server = self.for_document(&params.text_document.uri).await;
        if !server.state.lsp_features().document_links {
            return Ok(Vec::new());
        }
        Ok(super::super::annotations::color_presentation(&params))
    }

    pub(super) async fn folding_range_request(
        &self,
        params: FoldingRangeParams,
    ) -> Result<Option<Vec<FoldingRange>>> {
        let server = self.for_document(&params.text_document.uri).await;
        if !server.state.lsp_features().folding_ranges {
            return Ok(None);
        }
        Ok(super::super::document_structure::folding_ranges(
            &server.state,
            &params,
        ))
    }

    pub(super) async fn selection_range_request(
        &self,
        params: SelectionRangeParams,
    ) -> Result<Option<Vec<SelectionRange>>> {
        let server = self.for_document(&params.text_document.uri).await;
        if !server.state.lsp_features().folding_ranges {
            return Ok(None);
        }
        Ok(super::super::document_structure::selection_ranges(
            &server.state,
            &params,
        ))
    }
}
