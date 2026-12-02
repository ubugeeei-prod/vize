//! Original authored edits bound to the actual open-document snapshot.

use tower_lsp::lsp_types::{
    CodeActionOrCommand, Diagnostic, DocumentChanges, OptionalVersionedTextDocumentIdentifier,
    Range, TextDocumentEdit, Url, WorkspaceEdit,
};
use vize_l0::{SourceRoot, Span};
use vize_l1::edit::{EditSet, VersionedSource};

use super::{CodeActionService, IdeContext};
use crate::server::ServerState;

mod payload;
use payload::{Coordinates, EditPayload, LfCoordinates, LspCoordinates};

/// Supplied together with the request's real URI and shared authored buffer.
#[derive(Clone, Copy)]
pub(in crate::ide) struct LintEditStamp {
    pub(in crate::ide) revision: u64,
    pub(in crate::ide) version: i32,
}

impl CodeActionService {
    /// Only the server's advertised-client path supplies this captured stamp.
    pub(crate) fn code_actions_for_snapshot(
        ctx: &IdeContext,
        range: Range,
        diagnostics: &[Diagnostic],
        revision: u64,
        version: i32,
    ) -> Vec<CodeActionOrCommand> {
        Self::collect_actions(
            ctx,
            range,
            diagnostics,
            Some(LintEditStamp { revision, version }),
            #[cfg(feature = "experimental-setup-actions")]
            None,
        )
    }
}

/// Byte offsets are from an original descriptor body, never decoded coordinates.
pub(super) fn workspace_edit(
    ctx: &IdeContext,
    stamp: LintEditStamp,
    body: &str,
    body_start: usize,
    edits: &[vize_l0::diag::TextEdit],
) -> Option<WorkspaceEdit> {
    workspace_edit_for_snapshot(
        ctx.state,
        ctx.uri,
        &ctx.content,
        stamp,
        body,
        body_start,
        edits,
    )
}

/// Shared publication boundary for a captured SFC or standalone JSX snapshot.
/// The current document must still have its actual revision, client version,
/// and the physical source buffer that produced the authored byte edits.
pub(in crate::ide) fn workspace_edit_for_snapshot(
    state: &ServerState,
    uri: &Url,
    content: &str,
    stamp: LintEditStamp,
    body: &str,
    body_start: usize,
    edits: &[vize_l0::diag::TextEdit],
) -> Option<WorkspaceEdit> {
    checked_workspace_edit::<LfCoordinates, _>(state, uri, content, stamp, body, body_start, edits)
}

/// Native source projections retain authored byte spans and their LSP line
/// convention, transferring existing replacement buffers into the final packet.
pub(in crate::ide) fn workspace_edit_with_lsp_coordinates(
    ctx: &IdeContext,
    stamp: LintEditStamp,
    edits: Vec<vize_l0::diag::TextEdit>,
) -> Option<WorkspaceEdit> {
    checked_workspace_edit::<LspCoordinates, _>(
        ctx.state,
        ctx.uri,
        &ctx.content,
        stamp,
        &ctx.content,
        0,
        edits,
    )
}

fn checked_workspace_edit<C: Coordinates, E: EditPayload>(
    state: &ServerState,
    uri: &Url,
    content: &str,
    stamp: LintEditStamp,
    body: &str,
    body_start: usize,
    edits: E,
) -> Option<WorkspaceEdit> {
    let body_end = body_start.checked_add(body.len())?;
    if content.get(body_start..body_end)? != body {
        return None;
    }
    let frame = VersionedSource::new(
        (uri, stamp.revision),
        stamp.version,
        SourceRoot::new(content).ok()?,
    );
    let checked = edits
        .as_edits()
        .iter()
        .map(|edit| {
            let start = u32::try_from(body_start.checked_add(edit.start as usize)?).ok()?;
            let end = u32::try_from(body_start.checked_add(edit.end as usize)?).ok()?;
            // Refuse edits outside the actual body even if they fit the SFC.
            if edit.end as usize > body.len() {
                return None;
            }
            frame
                .edit(Span::new(start, end), edit.new_text.as_str())
                .ok()
        })
        .collect::<Option<Vec<_>>>()?;
    let set = EditSet::new(frame, &checked).ok()?;

    // No guard escapes this synchronous boundary or crosses an await.
    let document = state.documents.get(uri)?;
    let current_source = document.text_snapshot();
    let current = VersionedSource::new(
        (&document.uri, document.revision()),
        document.version,
        SourceRoot::new(&current_source).ok()?,
    );
    set.check_current(current).ok()?;
    let mut output = payload::positioned::<C>(content, set.edits().iter().map(|edit| edit.span()));
    // The private payload implementations never mutate the checked spans. End
    // their temporary borrows before moving an owned replacement into LSP.
    // The actual document guard stays alive through complete packet creation.
    drop(checked);
    edits.attach_replacements(&mut output)?;
    Some(WorkspaceEdit {
        changes: None,
        document_changes: Some(DocumentChanges::Edits(vec![TextDocumentEdit {
            text_document: OptionalVersionedTextDocumentIdentifier {
                uri: uri.clone(),
                version: Some(stamp.version),
            },
            edits: output,
        }])),
        change_annotations: None,
    })
}

#[cfg(test)]
mod tests;
