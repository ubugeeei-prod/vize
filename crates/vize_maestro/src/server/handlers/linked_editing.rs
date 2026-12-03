//! Standard linked-editing request routing.

use super::{
    LinkedEditingRangeParams, LinkedEditingRanges, MaestroServer, Result, position_to_offset,
};

pub(super) async fn request(
    server: &MaestroServer,
    params: LinkedEditingRangeParams,
) -> Result<Option<LinkedEditingRanges>> {
    // Positions belong to this actual URI and host, before configuration
    // admission can suspend. No document guard survives an await.
    #[cfg(feature = "retained-program")]
    let revision = || {
        server
            .state
            .documents
            .get(&params.text_document_position_params.text_document.uri)
            .map(|document| document.revision())
    };
    #[cfg(feature = "retained-program")]
    let authored_revision = revision();
    let admitted = server.for_pos(&params.text_document_position_params).await;
    #[cfg(feature = "retained-program")]
    if revision() != authored_revision {
        return Err(tower_lsp::jsonrpc::Error::content_modified());
    }
    let result = linked_editing_range(&admitted, &params).await;
    // Preserve existing cancellation/refusal envelopes. Other documents
    // cannot revoke successful work for this unchanged authored document.
    #[cfg(feature = "retained-program")]
    if result.is_ok() && revision() != authored_revision {
        return Err(tower_lsp::jsonrpc::Error::content_modified());
    }
    result
}

pub(super) async fn linked_editing_range(
    server: &MaestroServer,
    params: &LinkedEditingRangeParams,
) -> Result<Option<LinkedEditingRanges>> {
    #[cfg(not(feature = "retained-program"))]
    if !server.state.lsp_features().rename {
        return Ok(None);
    }

    #[cfg(feature = "retained-program")]
    match server.state.capture_native_linked_route() {
        crate::server::NativeLinkedNamesRoute::Disabled => return Ok(None),
        crate::server::NativeLinkedNamesRoute::Legacy => {}
        crate::server::NativeLinkedNamesRoute::Native(ticket) => {
            return server.native_linked_editing(params, ticket).await;
        }
    }

    let uri = &params.text_document_position_params.text_document.uri;
    let position = params.text_document_position_params.position;
    let Some(content) = server.state.documents.text_snapshot(uri) else {
        return Ok(None);
    };
    let Some(offset) = position_to_offset(&content, position.line, position.character) else {
        return Ok(None);
    };

    Ok(crate::ide::linked_editing::LinkedEditingService::ranges(
        &content,
        uri.path(),
        offset,
    ))
}
