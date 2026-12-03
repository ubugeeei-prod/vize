//! Explicit native endpoints and the opt-in standard linked-editing route.
use super::{MaestroServer, linked_editing::query_error};
use crate::source_project::navigation::NavigationRefusal;
use tower_lsp::{
    jsonrpc::Result,
    lsp_types::{
        DocumentHighlight, DocumentHighlightParams, GotoDefinitionParams, Location,
        ReferenceParams, Url,
    },
};

pub(super) const DEFINITION_METHOD: &str = "vize/nativeDefinition";
pub(super) const REFERENCES_METHOD: &str = "vize/nativeReferences";
pub(super) const TEMPLATE_DEFINITION_METHOD: &str = "vize/nativeTemplateDefinition";
pub(super) const TEMPLATE_REFERENCES_METHOD: &str = "vize/nativeTemplateReferences";
pub(super) const HIGHLIGHTS_METHOD: &str = "vize/nativeDocumentHighlight";
pub(super) const TEMPLATE_HIGHLIGHTS_METHOD: &str = "vize/nativeTemplateDocumentHighlight";
pub(super) const MODULE_LINKS_METHOD: &str = "vize/nativeModuleDocumentLinks";
mod module_links;

impl MaestroServer {
    pub(super) async fn native_highlights(
        &self,
        params: DocumentHighlightParams,
    ) -> Result<Vec<DocumentHighlight>> {
        let server = self.for_pos(&params.text_document_position_params).await;
        let request = params.text_document_position_params;
        server
            .native_navigation_project()?
            .highlights(&request.text_document.uri, request.position)
            .await
            .map_err(query_error)
    }

    pub(super) async fn native_template_highlights(
        &self,
        params: DocumentHighlightParams,
    ) -> Result<Vec<DocumentHighlight>> {
        let server = self.for_pos(&params.text_document_position_params).await;
        let request = params.text_document_position_params;
        server
            .native_navigation_project()?
            .template_highlights(&request.text_document.uri, request.position)
            .await
            .map_err(query_error)
    }
    pub(super) async fn native_template_definition(
        &self,
        params: GotoDefinitionParams,
    ) -> Result<Vec<Location>> {
        let server = self.for_pos(&params.text_document_position_params).await;
        let request = params.text_document_position_params;
        server
            .native_navigation_project()?
            .template_definition(&request.text_document.uri, request.position)
            .await
            .map_err(query_error)
    }

    pub(super) async fn native_template_references(
        &self,
        params: ReferenceParams,
    ) -> Result<Vec<Location>> {
        let server = self.for_pos(&params.text_document_position).await;
        let request = params.text_document_position;
        server
            .native_navigation_project()?
            .template_references(
                &request.text_document.uri,
                request.position,
                params.context.include_declaration,
            )
            .await
            .map_err(query_error)
    }

    pub(super) fn notify_native_navigation(&self, uri: &Url) {
        if let Some(project) = &self.navigation {
            project.notify_host_change(uri);
        }
    }

    pub(super) async fn native_definition(
        &self,
        params: GotoDefinitionParams,
    ) -> Result<Option<Location>> {
        let server = self.for_pos(&params.text_document_position_params).await;
        let request = params.text_document_position_params;
        server
            .native_navigation_project()?
            .definition(&request.text_document.uri, request.position)
            .await
            .map_err(query_error)
    }

    pub(super) async fn native_references(&self, params: ReferenceParams) -> Result<Vec<Location>> {
        let server = self.for_pos(&params.text_document_position).await;
        let request = params.text_document_position;
        server
            .native_navigation_project()?
            .references(
                &request.text_document.uri,
                request.position,
                params.context.include_declaration,
            )
            .await
            .map_err(query_error)
    }
}

#[cfg(test)]
mod tests;
