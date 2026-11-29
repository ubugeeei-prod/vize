//! Checker candidates for an authored literal, with edits in authored source.

use serde_json::Value;
use tower_lsp::lsp_types::{CompletionItem, CompletionResponse, CompletionTextEdit, TextEdit};
use vize_canon::CorsaBridge;

use crate::ide::completion::CompletionService;
use crate::ide::corsa_support::{self, CanonicalVirtualDocument, LiteralProjection};
use crate::ide::{IdeContext, template_expression};
use crate::virtual_code::BlockType;

pub(in crate::ide::completion) async fn complete(
    ctx: &IdeContext<'_>,
    bridge: Option<&CorsaBridge>,
) -> Option<CompletionResponse> {
    let bridge = bridge.filter(|bridge| bridge.is_initialized())?;
    let document = corsa_support::open_canonical_virtual_document(ctx, bridge).await?;
    let projections =
        corsa_support::canonical_literal_projections(&document, &ctx.content, ctx.offset);
    if !matches!(ctx.block_type, Some(BlockType::Template)) || projections == [const { None }; 3] {
        let caret = corsa_support::canonical_source_offset_to_position(&document, ctx.offset)?;
        let owner = projections
            .iter()
            .flatten()
            .find(|projection| projection.position(&document, ctx.offset) == caret);
        return request(ctx, bridge, &document, caret, owner).await;
    }
    // A weaker projection is asked only when a stronger one has no answer: an
    // unresolved declared type must not hide candidates the value itself has.
    for projection in projections.iter().flatten() {
        let caret = projection.position(&document, ctx.offset);
        let response = request(ctx, bridge, &document, caret, Some(projection)).await;
        if response.is_some() {
            return response;
        }
    }
    None
}

async fn request(
    ctx: &IdeContext<'_>,
    bridge: &CorsaBridge,
    document: &CanonicalVirtualDocument,
    (line, character): (u32, u32),
    projection: Option<&LiteralProjection>,
) -> Option<CompletionResponse> {
    let items = CompletionService::request_presented(
        ctx,
        bridge,
        &document.request_uri,
        line,
        character,
        |raw, item| {
            if let Some(projection) = projection {
                attach_authored_edit(ctx, document, projection, raw, item);
            }
        },
    )
    .await;
    (!items.is_empty()).then_some(CompletionResponse::Array(items))
}

/// Replace the authored literal's contents, as the checker does in its own
/// document. Without the edit an editor picks the word under the caret, which
/// splits values such as `/about` or `form.help`.
fn attach_authored_edit(
    ctx: &IdeContext<'_>,
    document: &CanonicalVirtualDocument,
    projection: &LiteralProjection,
    raw: &Value,
    item: &mut CompletionItem,
) {
    let Some(mut edit) = raw
        .get("textEdit")
        .and_then(|edit| serde_json::from_value::<TextEdit>(edit.clone()).ok())
    else {
        return;
    };
    let Some(range) = projection.authored_edit_range(document, &ctx.content, edit.range) else {
        return;
    };
    edit.range = range;
    // Inside an attribute the candidate must not close the attribute value.
    if matches!(ctx.block_type, Some(BlockType::Template)) {
        match template_expression::directive_value_delimiter(&ctx.content, ctx.offset) {
            Some(b'"') => edit.new_text = edit.new_text.replace('"', "&quot;"),
            Some(b'\'') => edit.new_text = edit.new_text.replace('\'', "&#39;"),
            _ => {}
        }
    }
    item.text_edit = Some(CompletionTextEdit::Edit(edit));
}
