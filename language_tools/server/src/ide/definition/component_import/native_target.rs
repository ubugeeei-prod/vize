//! A component's package branch selected by the current native project.

use std::path::PathBuf;

use tower_lsp::lsp_types::GotoDefinitionResponse;
use vize_typechecker_session::CorsaBridge;

use crate::ide::IdeContext;

mod import_binding;

/// At a completion gap the cursor is outside the tag name and any parsed
/// attribute. Authenticate the opening token against the same source snapshot.
pub(crate) fn setup_component_file_at_tag(
    ctx: &IdeContext<'_>,
    name: &str,
    tag_start: usize,
) -> Option<PathBuf> {
    if vize_shared_lib::is_platform_tag(name) {
        return None;
    }
    // HTML contexts start at `<`; Pug contexts already start at the name.
    let name_start = if ctx.content.as_bytes().get(tag_start) == Some(&b'<') {
        tag_start + 1
    } else {
        tag_start
    };
    let tag = IdeContext::with_content(ctx.state, ctx.uri, name_start, ctx.content.clone());
    let (_, specifier) = import_binding::default_import(&tag, name)?;
    let path = super::helpers::resolve_import_path_in(ctx, &specifier)?;
    super::is_vue_path(&path).then_some(path)
}

/// The synchronous path intentionally refuses conditional/legacy ambiguity.
/// Authenticate the original setup value import at this use, ask the same
/// native module-definition query as its specifier, then accept only a selected
/// Vue default export. Barrels need a native symbol
/// query; following their re-export text here could select a commented export.
pub(crate) async fn resolve_native_component_file(
    ctx: &IdeContext<'_>,
    component_name: &str,
    bridge: &CorsaBridge,
) -> Option<PathBuf> {
    if !bridge.is_initialized() {
        return None;
    }
    let specifier_offset = import_binding::default_import_offset(ctx, component_name)?;
    let definition = super::super::module_specifier::definition_at_offset_with_corsa(
        ctx,
        bridge,
        specifier_offset,
    )
    .await?;
    let locations = match definition {
        GotoDefinitionResponse::Scalar(location) => vec![location],
        GotoDefinitionResponse::Array(locations) => locations,
        GotoDefinitionResponse::Link(_) => return None,
    };
    // Module augmentations can return both the Vue file and another source.
    // Every native answer participates in authority; discarding the non-Vue
    // part would silently replace an augmented contract with the SFC alone.
    let mut targets = locations
        .into_iter()
        .map(|location| location.uri.to_file_path())
        .collect::<Result<Vec<_>, _>>()
        .ok()?;
    targets.sort();
    targets.dedup();
    let mut targets = targets.into_iter();
    let selected = targets.next()?;
    (targets.next().is_none() && super::is_vue_path(&selected)).then_some(selected)
}

#[cfg(test)]
mod tests;
