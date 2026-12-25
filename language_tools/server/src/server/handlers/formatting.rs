//! Document, range and on-type formatting request routing.

use super::{
    DocumentFormattingParams, DocumentOnTypeFormattingParams, DocumentRangeFormattingParams,
    MaestroServer, Result, TextEdit,
};

pub(super) async fn formatting(
    server: &MaestroServer,
    params: DocumentFormattingParams,
) -> Result<Option<Vec<TextEdit>>> {
    if !server.state.lsp_features().formatting {
        return Ok(None);
    }

    let uri = &params.text_document.uri;

    // Standalone (petite-vue) HTML documents are not SFCs: running the SFC
    // formatter over them corrupts the file. Skip until a dedicated HTML
    // formatter lands (#1393).
    if crate::utils::is_standalone_html_path(uri.path()) {
        return Ok(None);
    }

    let Some(_content) = server.state.documents.text_snapshot(uri) else {
        return Ok(None);
    };
    #[cfg(feature = "glyph")]
    {
        let formatter_path = uri
            .to_file_path()
            .unwrap_or_else(|_| std::path::PathBuf::from(uri.path()));
        let Ok(context) = server.state.try_formatter_context_for_path(&formatter_path) else {
            return Ok(None);
        };
        if is_tsrx(uri) {
            return Ok(super::super::format::format_tsrx_document_with_context(
                &_content, &context,
            ));
        }
        Ok(super::super::format::format_document_with_context(
            &_content,
            &context,
            server.state.type_checker_vue_version(),
        ))
    }
    #[cfg(not(feature = "glyph"))]
    Ok(None)
}

pub(super) async fn range_formatting(
    server: &MaestroServer,
    params: DocumentRangeFormattingParams,
) -> Result<Option<Vec<TextEdit>>> {
    if !server.state.lsp_features().formatting {
        return Ok(None);
    }

    let uri = &params.text_document.uri;
    let _range = params.range;

    // See `formatting`: standalone HTML must not go through the SFC formatter.
    // TSRX modules are formatted whole, never by range.
    if crate::utils::is_standalone_html_path(uri.path()) || is_tsrx(uri) {
        return Ok(None);
    }

    let Some(_content) = server.state.documents.text_snapshot(uri) else {
        return Ok(None);
    };
    #[cfg(feature = "glyph")]
    {
        let path = uri.path();
        let formatter_path = uri
            .to_file_path()
            .unwrap_or_else(|_| std::path::PathBuf::from(path));
        let Ok(context) = server.state.try_formatter_context_for_path(&formatter_path) else {
            return Ok(None);
        };
        Ok(super::super::format::format_range_with_context(
            &_content,
            path,
            _range,
            &context,
            server.state.type_checker_vue_version(),
        ))
    }
    #[cfg(not(feature = "glyph"))]
    Ok(None)
}

pub(super) async fn on_type_formatting(
    server: &MaestroServer,
    params: DocumentOnTypeFormattingParams,
) -> Result<Option<Vec<TextEdit>>> {
    if !server.state.lsp_features().formatting {
        return Ok(None);
    }

    let uri = &params.text_document_position.text_document.uri;

    // See `formatting`: standalone HTML must not go through the SFC formatter.
    // TSRX modules are formatted whole, never by range.
    if crate::utils::is_standalone_html_path(uri.path()) || is_tsrx(uri) {
        return Ok(None);
    }

    let Some(_content) = server.state.documents.text_snapshot(uri) else {
        return Ok(None);
    };
    #[cfg(feature = "glyph")]
    {
        let position = params.text_document_position.position;
        let path = uri.path();
        let formatter_path = uri
            .to_file_path()
            .unwrap_or_else(|_| std::path::PathBuf::from(path));
        let Ok(context) = server.state.try_formatter_context_for_path(&formatter_path) else {
            return Ok(None);
        };
        Ok(super::super::format::format_on_type_with_context(
            &_content,
            path,
            position,
            &context,
            server.state.type_checker_vue_version(),
        ))
    }
    #[cfg(not(feature = "glyph"))]
    Ok(None)
}

fn is_tsrx(uri: &tower_lsp::lsp_types::Url) -> bool {
    let path = uri
        .to_file_path()
        .unwrap_or_else(|_| std::path::PathBuf::from(uri.path()));
    vize_shared_lib::dialect::FileKind::of_path(&path)
        == Some(vize_shared_lib::dialect::FileKind::Tsrx)
}
