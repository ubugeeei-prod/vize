//! Original authored edits bound to the actual open-document snapshot.

use tower_lsp::lsp_types::{
    CodeActionOrCommand, Diagnostic, DocumentChanges, OneOf,
    OptionalVersionedTextDocumentIdentifier, Position, Range, TextDocumentEdit, TextEdit,
    WorkspaceEdit,
};
use vize_l0::line_index::offset_to_line_col;
use vize_l0::{SmallVec, SourceRoot};
use vize_l1::edit::VersionedSource;

use super::{CodeActionService, IdeContext};

/// Supplied together with the request's real URI and shared authored buffer.
#[derive(Clone, Copy)]
pub(super) struct LintEditStamp {
    pub(super) revision: u64,
    pub(super) version: i32,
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
    edits: &[vize_patina::TextEdit],
) -> Option<WorkspaceEdit> {
    let body_end = body_start.checked_add(body.len())?;
    let original_body = ctx.content.get(body_start..body_end)?;
    if original_body != body {
        return None;
    }
    let frame = VersionedSource::new(
        (ctx.uri, stamp.revision),
        stamp.version,
        SourceRoot::new(&ctx.content).ok()?,
    );
    let mut checked = SmallVec::new();
    let set =
        vize_patina::TextEdit::checked_plan(frame, original_body, body_start, edits, &mut checked)
            .ok()?;

    // No guard escapes this synchronous boundary or crosses an await.
    let document = ctx.state.documents.get(ctx.uri)?;
    let current_source = document.text_snapshot();
    let current = VersionedSource::new(
        (&document.uri, document.revision()),
        document.version,
        SourceRoot::new(&current_source).ok()?,
    );
    set.check_current(current).ok()?;
    let edits = set
        .edits()
        .iter()
        .map(|edit| {
            let span = edit.span();
            let (start_line, start_character) =
                offset_to_line_col(&ctx.content, span.start as usize);
            let (end_line, end_character) = offset_to_line_col(&ctx.content, span.end as usize);
            OneOf::Left(TextEdit {
                range: Range::new(
                    Position::new(start_line, start_character),
                    Position::new(end_line, end_character),
                ),
                new_text: edit.replacement().into(),
            })
        })
        .collect();
    Some(WorkspaceEdit {
        changes: None,
        document_changes: Some(DocumentChanges::Edits(vec![TextDocumentEdit {
            text_document: OptionalVersionedTextDocumentIdentifier {
                uri: ctx.uri.clone(),
                version: Some(stamp.version),
            },
            edits,
        }])),
        change_annotations: None,
    })
}

#[cfg(test)]
mod tests;

#[cfg(all(test, feature = "micro-profiling"))]
mod checked_plan_probe;
