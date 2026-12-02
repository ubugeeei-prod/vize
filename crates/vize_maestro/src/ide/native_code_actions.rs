//! Atomic, versioned TypeScript fixes for exact authored Vue ranges.
#![expect(
    clippy::disallowed_types,
    reason = "tower-lsp lsp_types take std String/HashMap values, built with to_string/format!"
)]

#[cfg(test)]
use tower_lsp::lsp_types::WorkspaceEdit;
use tower_lsp::lsp_types::{
    CodeAction, CodeActionKind, CodeActionOrCommand, DocumentChanges, OneOf, Position, Range,
    TextEdit,
};
use vize_canon::{LspPosition, LspRange};
use vize_l0::diag::TextEdit as AuthoredEdit;

use super::code_action::{CodeActionService, LintEditStamp, workspace_edit_with_lsp_coordinates};
use crate::ide::{IdeContext, corsa_support, position_to_offset};
use import_projection::ImportProjection;

#[cfg(test)]
mod authority_tests;
mod binding_origins;
mod import_projection;
#[cfg(test)]
mod tests;

impl CodeActionService {
    pub(crate) async fn native_actions(
        ctx: &IdeContext<'_>,
        range: Range,
        kinds: &[CodeActionKind],
        revision: u64,
        version: i32,
    ) -> Vec<CodeActionOrCommand> {
        if kinds.is_empty()
            || !ctx.state.is_lsp_typecheck_enabled()
            || !ctx.uri.path().ends_with(".vue")
            || ctx.uri.path().ends_with(".art.vue")
        {
            return vec![];
        }
        let stamp = LintEditStamp { revision, version };
        let Some(bridge) = ctx.state.get_corsa_bridge().await else {
            return vec![];
        };
        let Some(document) = corsa_support::open_canonical_virtual_document(ctx, &bridge).await
        else {
            return vec![];
        };
        let Some(virtual_range) = request_range(ctx, &document, range) else {
            return vec![];
        };
        let requested = kinds.iter().map(|kind| kind.as_str().into()).collect();
        let response = match bridge
            .code_actions(&document.request_uri, virtual_range, requested)
            .await
        {
            Ok(Some(response)) => response,
            Ok(None) => return vec![],
            Err(error) => {
                tracing::warn!(%error, uri = %ctx.uri, "native code-action request failed");
                return vec![];
            }
        };
        let actions = match serde_json::from_value::<Vec<CodeActionOrCommand>>(response) {
            Ok(actions) => actions,
            Err(error) => {
                tracing::warn!(%error, uri = %ctx.uri, "invalid native code-action response");
                return vec![];
            }
        };
        actions
            .into_iter()
            .filter_map(|action| {
                let CodeActionOrCommand::CodeAction(action) = action else {
                    return None;
                };
                map_action(ctx, &document, stamp, kinds, action)
                    .map(CodeActionOrCommand::CodeAction)
            })
            .collect()
    }
}

/// Whole-document TypeScript source actions this server forwards to tsgo and
/// advertises. Each has a real-tsgo whole-SFC oracle.
pub(crate) const NATIVE_SOURCE_KINDS: [&str; 4] = [
    "source.organizeImports",
    "source.sortImports",
    "source.removeUnusedImports",
    FIX_ALL,
];

const FIX_ALL: &str = "source.fixAll";

impl CodeActionService {
    /// Organize, sort or remove imports, or fix all, in a Vue SFC script.
    pub(crate) async fn native_source_actions(
        ctx: &IdeContext<'_>,
        kinds: &[CodeActionKind],
        revision: u64,
        version: i32,
    ) -> Vec<CodeActionOrCommand> {
        if kinds.is_empty()
            || !ctx.state.is_lsp_typecheck_enabled()
            || !ctx.uri.path().ends_with(".vue")
            || ctx.uri.path().ends_with(".art.vue")
        {
            return vec![];
        }
        let stamp = LintEditStamp { revision, version };
        let (fix_all, imports): (Vec<_>, Vec<_>) = kinds
            .iter()
            .cloned()
            .partition(|kind| kind.as_str() == FIX_ALL);
        let mut actions = Self::import_source_actions(ctx, &imports, stamp).await;
        if !fix_all.is_empty() {
            actions.extend(Self::fix_all_actions(ctx, stamp).await);
        }
        actions
    }

    /// Fix all runs on the canonical document, where the checker sees the
    /// whole SFC. Like a quick fix, every edit must map exactly onto authored
    /// text and keep its references' bindings, or the action is dropped whole.
    async fn fix_all_actions(
        ctx: &IdeContext<'_>,
        stamp: LintEditStamp,
    ) -> Vec<CodeActionOrCommand> {
        let Some(bridge) = ctx.state.get_corsa_bridge().await else {
            return vec![];
        };
        let Some(document) = corsa_support::open_canonical_virtual_document(ctx, &bridge).await
        else {
            return vec![];
        };
        let response = match bridge
            .source_actions(&document.request_uri, vec![FIX_ALL.into()])
            .await
        {
            Ok(Some(response)) => response,
            Ok(None) => return vec![],
            Err(error) => {
                tracing::warn!(%error, uri = %ctx.uri, "native fix-all request failed");
                return vec![];
            }
        };
        let actions = match serde_json::from_value::<Vec<CodeActionOrCommand>>(response) {
            Ok(actions) => actions,
            Err(error) => {
                tracing::warn!(%error, uri = %ctx.uri, "invalid native fix-all response");
                return vec![];
            }
        };
        actions
            .into_iter()
            .filter_map(|action| {
                let CodeActionOrCommand::CodeAction(action) = action else {
                    return None;
                };
                if action.kind.as_ref()?.as_str() != FIX_ALL {
                    return None;
                }
                map_action_edits(ctx, &document, stamp, action).map(CodeActionOrCommand::CodeAction)
            })
            .collect()
    }

    /// tsgo answers import actions on [`ImportProjection`]; every edit must
    /// land on the authored script or the action is dropped whole.
    async fn import_source_actions(
        ctx: &IdeContext<'_>,
        kinds: &[CodeActionKind],
        stamp: LintEditStamp,
    ) -> Vec<CodeActionOrCommand> {
        if kinds.is_empty() {
            return vec![];
        }
        let Some(projection) = ImportProjection::build(ctx) else {
            return vec![];
        };
        let Some(bridge) = ctx.state.get_corsa_bridge().await else {
            return vec![];
        };
        let request_uri = match bridge
            .open_or_update_virtual_document(&projection.path, &projection.text)
            .await
        {
            Ok(uri) => uri,
            Err(error) => {
                tracing::warn!(%error, uri = %ctx.uri, "import projection could not be opened");
                return vec![];
            }
        };
        let requested = kinds.iter().map(|kind| kind.as_str().into()).collect();
        let response = bridge.source_actions(&request_uri, requested).await;
        if let Err(error) = bridge.close_virtual_document(&request_uri).await {
            tracing::warn!(%error, uri = %ctx.uri, "import projection could not be closed");
        }
        let response = match response {
            Ok(Some(response)) => response,
            Ok(None) => return vec![],
            Err(error) => {
                tracing::warn!(%error, uri = %ctx.uri, "native source-action request failed");
                return vec![];
            }
        };
        let actions = match serde_json::from_value::<Vec<CodeActionOrCommand>>(response) {
            Ok(actions) => actions,
            Err(error) => {
                tracing::warn!(%error, uri = %ctx.uri, "invalid native source-action response");
                return vec![];
            }
        };
        actions
            .into_iter()
            .filter_map(|action| {
                let CodeActionOrCommand::CodeAction(action) = action else {
                    return None;
                };
                if !action
                    .kind
                    .as_ref()
                    .is_some_and(|kind| kinds.contains(kind))
                {
                    return None;
                }
                map_projection_action(ctx, &projection, &request_uri, stamp, action)
                    .map(CodeActionOrCommand::CodeAction)
            })
            .collect()
    }
}

fn map_projection_action(
    ctx: &IdeContext<'_>,
    projection: &ImportProjection,
    request_uri: &str,
    stamp: LintEditStamp,
    mut action: CodeAction,
) -> Option<CodeAction> {
    if action.command.is_some() {
        return None;
    }
    let original = action.edit.take()?;
    let mut edits = Vec::new();
    let mut add = |uri: &str, edit: TextEdit| -> Option<()> {
        if uri != request_uri {
            return None;
        }
        let span = projection.authored_span(ctx, edit.range)?;
        edits.push(AuthoredEdit {
            start: span.start,
            end: span.end,
            new_text: vize_l0::String::from_string_buffer(edit.new_text),
        });
        Some(())
    };
    if original.changes.is_some() && original.document_changes.is_some() {
        return None;
    }
    for (uri, changes) in original.changes.into_iter().flatten() {
        for edit in changes {
            add(uri.as_str(), edit)?;
        }
    }
    if let Some(changes) = original.document_changes {
        let DocumentChanges::Edits(changes) = changes else {
            return None;
        };
        for change in changes {
            for edit in change.edits {
                let OneOf::Left(edit) = edit else {
                    return None;
                };
                add(change.text_document.uri.as_str(), edit)?;
            }
        }
    }
    let edits = ordered_edits(edits)?;
    if edits.is_empty() {
        return None;
    }
    action.edit = Some(workspace_edit_with_lsp_coordinates(ctx, stamp, edits)?);
    action.diagnostics = None;
    action.data = None;
    Some(action)
}

fn request_range(
    ctx: &IdeContext<'_>,
    document: &corsa_support::CanonicalVirtualDocument,
    range: Range,
) -> Option<LspRange> {
    let map = |position: Position| {
        let offset = position_to_offset(&ctx.content, position.line, position.character)?;
        let (line, character) =
            corsa_support::canonical_source_offset_to_position(document, offset)?;
        Some(Position::new(line, character))
    };
    let generated = Range::new(map(range.start)?, map(range.end)?);
    // Navigation mappings may approximate a desugared token. Writable actions
    // require an exact round trip, even when invoked at an empty cursor range.
    if corsa_support::map_canonical_exact_edit_range(ctx, document, generated)? != range {
        return None;
    }
    Some(LspRange {
        start: LspPosition {
            line: generated.start.line,
            character: generated.start.character,
        },
        end: LspPosition {
            line: generated.end.line,
            character: generated.end.character,
        },
    })
}

fn map_action(
    ctx: &IdeContext<'_>,
    document: &corsa_support::CanonicalVirtualDocument,
    stamp: LintEditStamp,
    requested: &[CodeActionKind],
    action: CodeAction,
) -> Option<CodeAction> {
    let kind = action.kind.as_ref()?;
    if !is_native_range_kind(kind)
        || !requested.iter().any(|requested| {
            kind == requested
                || kind
                    .as_str()
                    .strip_prefix(requested.as_str())
                    .is_some_and(|suffix| suffix.starts_with('.'))
        })
    {
        return None;
    }
    map_action_edits(ctx, document, stamp, action)
}

fn is_native_range_kind(kind: &CodeActionKind) -> bool {
    kind == &CodeActionKind::QUICKFIX
        || kind == &CodeActionKind::REFACTOR
        || kind.as_str().starts_with("refactor.")
}

/// Translate one backend action's edits onto the authored SFC, all or none.
fn map_action_edits(
    ctx: &IdeContext<'_>,
    document: &corsa_support::CanonicalVirtualDocument,
    stamp: LintEditStamp,
    mut action: CodeAction,
) -> Option<CodeAction> {
    if action.command.is_some() {
        return None;
    }
    let original = action.edit.take()?;
    if original.changes.is_some() && original.document_changes.is_some() {
        return None;
    }
    let mut edits = Vec::new();
    let mut generated_edits = Vec::new();
    let mut add = |uri: &str, edit: TextEdit| -> Option<()> {
        if uri != document.request_uri.as_str() {
            return None;
        }
        let span = corsa_support::map_canonical_exact_edit_span(ctx, document, edit.range)?;
        let new_text = if edit.new_text.contains('\n') {
            let (authored_line, _) =
                crate::ide::offset_to_position(&ctx.content, span.start as usize);
            relayout(
                &edit.new_text,
                line_layout(&document.virtual_result.code, edit.range.start.line).0,
                line_layout(&ctx.content, authored_line),
            )
        } else {
            // The existing layout function copies a single line unchanged.
            // Do not scan source/generated lines for unused indentation.
            edit.new_text.clone()
        };
        generated_edits.push(edit);
        edits.push(AuthoredEdit {
            start: span.start,
            end: span.end,
            new_text: vize_l0::String::from_string_buffer(new_text),
        });
        Some(())
    };
    if let Some(changes) = original.changes {
        for (uri, changes) in changes {
            for edit in changes {
                add(uri.as_str(), edit)?;
            }
        }
    }
    if let Some(changes) = original.document_changes {
        let DocumentChanges::Edits(changes) = changes else {
            return None;
        };
        for change in changes {
            for edit in change.edits {
                // Annotations can require confirmation and must not be silently
                // stripped when translating an edit to another document.
                let OneOf::Left(edit) = edit else {
                    return None;
                };
                add(change.text_document.uri.as_str(), edit)?;
            }
        }
    }
    let edits = ordered_edits(edits)?;
    if edits.is_empty() {
        return None;
    }
    binding_origins::preserves_binding_origins(ctx, document, generated_edits)?;
    action.edit = Some(workspace_edit_with_lsp_coordinates(ctx, stamp, edits)?);
    action.diagnostics = None;
    action.data = None;
    Some(action)
}

/// The leading whitespace of a 0-based line, and whether it ends in CRLF.
fn line_layout(text: &str, line: u32) -> (&str, bool) {
    let line = text.split('\n').nth(line as usize).unwrap_or_default();
    let indent = line.len() - line.trim_start_matches([' ', '\t']).len();
    (line.get(..indent).unwrap_or_default(), line.ends_with('\r'))
}

/// tsgo lays inserted lines out for the generated line, which can be nested
/// deeper than the authored one (`<script setup>` sits inside `__setup()`)
/// and ends in LF. Use the authored line's base indent and line ending,
/// unless an inserted line does not start with the generated indent.
fn relayout(text: &str, generated: &str, (indent, crlf): (&str, bool)) -> String {
    let mut lines = text.split('\n');
    let first = lines.next().unwrap_or_default();
    let rest: Vec<_> = lines.collect();
    if rest
        .iter()
        .any(|line| !line.trim().is_empty() && !line.starts_with(generated))
    {
        return text.to_string();
    }
    let mut out = String::from(first);
    for line in rest {
        if crlf && !out.ends_with('\r') {
            out.push('\r');
        }
        out.push('\n');
        match line.strip_prefix(generated) {
            Some(tail) => {
                out.push_str(indent);
                out.push_str(tail);
            }
            None => out.push_str(line),
        }
    }
    out
}

fn ordered_edits(mut edits: Vec<AuthoredEdit>) -> Option<Vec<AuthoredEdit>> {
    edits.sort_by_key(|edit| (edit.start, edit.end));
    let mut retained = 0;
    for index in 0..edits.len() {
        if retained > 0 {
            let previous = edits.get(retained - 1)?;
            let edit = edits.get(index)?;
            if previous.start == edit.start && previous.end == edit.end && edit.start == edit.end {
                // LSP preserves the original array order for same-position
                // insertions. Coalesce them so every client applies it alike.
                let replacement = core::mem::take(&mut edits.get_mut(index)?.new_text);
                let previous = edits.get_mut(retained - 1)?;
                let mut buffer = core::mem::take(&mut previous.new_text).into_string();
                buffer.push_str(&replacement);
                previous.new_text = vize_l0::String::from_string_buffer(buffer);
                continue;
            }
            if previous.end > edit.start || previous.start == edit.start {
                return None;
            }
        }
        if retained != index {
            edits.swap(retained, index);
        }
        retained += 1;
    }
    edits.truncate(retained);
    Some(edits)
}
