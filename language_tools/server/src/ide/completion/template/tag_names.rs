//! Tag-name completions use authored markup ranges and component scope.
use crate::ide::{IdeContext, offset_to_position};
use std::collections::BTreeMap;
use tower_lsp::lsp_types::{
    CompletionItem, CompletionItemKind, CompletionTextEdit, InsertTextFormat, Position, Range,
    TextEdit,
};
use vize_ast::BindingType;
use vize_semantic::naming::hyphenate;
use vize_shared_lib::dom_tag_config::{HTML_TAGS, SVG_TAGS};

struct TagNameContext<'a> {
    start: usize,
    end: usize,
    prefix: &'a str,
}

fn context<'a>(ctx: &'a IdeContext<'_>) -> Option<TagNameContext<'a>> {
    if crate::ide::is_in_vue_template_expression(&ctx.content, ctx.offset) {
        return None;
    }
    let descriptor = ctx.descriptor()?;
    let template = descriptor.template.as_ref()?;
    let mut offset = template.loc.start;
    let mut opening = None;
    let mut quote = None;
    while offset < ctx.offset {
        let rest = ctx.content.get(offset..)?;
        if quote.is_none() && rest.starts_with("<!--") {
            let end = offset + rest.find("-->")? + 3;
            if end > ctx.offset {
                return None;
            }
            offset = end;
            continue;
        }
        let ch = rest.chars().next()?;
        if let Some(delimiter) = quote {
            if ch == delimiter {
                quote = None;
            }
        } else {
            match ch {
                '<' => opening = Some(offset),
                '>' => opening = None,
                '\'' | '"' if opening.is_some() => quote = Some(ch),
                _ => {}
            }
        }
        offset += ch.len_utf8();
    }
    if quote.is_some() {
        return None;
    }
    let mut start = opening? + 1;
    if ctx.content.as_bytes().get(start) == Some(&b'/') {
        start += 1;
    }
    let prefix = ctx.content.get(start..ctx.offset)?;
    if !prefix.chars().all(is_tag_name_char) {
        return None;
    }
    let end = ctx.offset
        + ctx
            .content
            .get(ctx.offset..)?
            .chars()
            .take_while(|ch| is_tag_name_char(*ch))
            .map(char::len_utf8)
            .sum::<usize>();
    Some(TagNameContext { start, end, prefix })
}

fn is_tag_name_char(ch: char) -> bool {
    ch.is_alphanumeric() || matches!(ch, '-' | '_' | ':' | '.')
}

pub(super) fn complete(
    ctx: &IdeContext<'_>,
    globals: &[vize_shared_lib::String],
) -> Option<Vec<CompletionItem>> {
    let tag = context(ctx)?;
    let analysis = crate::ide::template_scope::analyze(ctx);
    complete_analyzed(
        ctx,
        tag,
        globals,
        analysis.as_ref().map(|(croquis, _)| croquis),
        &BTreeMap::new(),
    )
}

fn complete_analyzed(
    ctx: &IdeContext<'_>,
    tag: TagNameContext<'_>,
    globals: &[vize_shared_lib::String],
    analysis: Option<&vize_semantic::Croquis>,
    component_types: &BTreeMap<vize_shared_lib::String, bool>,
) -> Option<Vec<CompletionItem>> {
    let mut names = BTreeMap::<vize_shared_lib::String, (CompletionItemKind, &'static str)>::new();
    for name in HTML_TAGS.iter().chain(SVG_TAGS.iter()) {
        names.insert(
            (*name).into(),
            (CompletionItemKind::KEYWORD, "Native element"),
        );
    }
    for item in super::components::builtin_component_completions() {
        component(&mut names, &item.label, "Vue component");
    }
    if ctx.state.lsp_features().legacy_vue2 {
        for item in super::components::legacy_vue2_component_completions() {
            component(&mut names, &item.label, "Vue component");
        }
    }
    if let Some(croquis) = analysis {
        if croquis.bindings.is_script_setup {
            for (name, kind) in &croquis.bindings.bindings {
                if matches!(kind, BindingType::Props | BindingType::LiteralConst) {
                    continue;
                }
                let guess = name.chars().next().is_some_and(char::is_uppercase)
                    || crate::ide::definition::component_import::resolve_component_file(ctx, name)
                        .is_some();
                if component_types.get(name).copied().unwrap_or(guess) {
                    component(&mut names, name, "Component in script setup");
                }
            }
        }
        for registration in &croquis.component_registrations {
            component(&mut names, &registration.name, "Registered component");
        }
    }
    for name in globals {
        component(&mut names, name, "Global component");
    }
    let (start_line, start_character) = offset_to_position(&ctx.content, tag.start);
    let (end_line, end_character) = offset_to_position(&ctx.content, tag.end);
    let range = Range::new(
        Position::new(start_line, start_character),
        Position::new(end_line, end_character),
    );
    Some(
        names
            .into_iter()
            .filter(|(name, _)| name.starts_with(tag.prefix))
            .map(|(name, (kind, detail))| CompletionItem {
                label: name.as_str().into(),
                kind: Some(kind),
                detail: Some(detail.into()),
                insert_text_format: Some(InsertTextFormat::PLAIN_TEXT),
                text_edit: Some(CompletionTextEdit::Edit(TextEdit {
                    range,
                    new_text: name.as_str().into(),
                })),
                sort_text: Some(name.as_str().into()),
                ..Default::default()
            })
            .collect(),
    )
}

fn component(
    names: &mut BTreeMap<vize_shared_lib::String, (CompletionItemKind, &'static str)>,
    name: &str,
    detail: &'static str,
) {
    names.insert(name.into(), (CompletionItemKind::CLASS, detail));
    names.insert(component_alias(name), (CompletionItemKind::CLASS, detail));
}

fn component_alias(name: &str) -> vize_shared_lib::String {
    hyphenate(name).to_ascii_lowercase().as_str().into()
}

#[cfg(any(test, feature = "native"))]
pub(super) fn component_matches_prefix(name: &str, prefix: &str) -> bool {
    name.starts_with(prefix) || component_alias(name).starts_with(prefix)
}

#[cfg(feature = "native")]
pub(in crate::ide::completion) async fn complete_with_globals(
    ctx: &IdeContext<'_>,
    bridge: Option<&vize_typechecker_session::CorsaBridge>,
) -> Option<Vec<CompletionItem>> {
    let tag = context(ctx)?;
    let globals = ctx.state.global_component_tag_names().await;
    let mut items = if !ctx.state.is_lsp_typecheck_enabled() || bridge.is_none() {
        complete(ctx, &globals)?
    } else if let Some((croquis, _)) = crate::ide::template_scope::analyze(ctx) {
        let analysis = super::tag_types::script_analysis(ctx, croquis)?;
        let types = super::tag_types::classify(ctx, &analysis, bridge?, tag.prefix).await;
        complete_analyzed(
            ctx,
            context(ctx)?,
            &globals,
            Some(&analysis.croquis),
            &types,
        )?
    } else {
        complete_analyzed(ctx, context(ctx)?, &globals, None, &BTreeMap::new())?
    };
    append_unimported_components(ctx, &tag, &mut items).await;
    Some(items)
}

#[cfg(feature = "native")]
#[expect(
    clippy::disallowed_macros,
    reason = "LSP completion detail owns standard String text"
)]
async fn append_unimported_components(
    ctx: &IdeContext<'_>,
    tag: &TagNameContext<'_>,
    items: &mut Vec<CompletionItem>,
) {
    if tag.prefix.is_empty()
        || ctx.content.as_bytes().get(tag.start.saturating_sub(1)) == Some(&b'/')
    {
        return;
    }
    let Some(imports) = crate::ide::completion::imports::ImportContext::new(ctx, true, true) else {
        return;
    };
    let Some(directory) = ctx
        .uri
        .to_file_path()
        .ok()
        .and_then(|path| path.parent().map(std::path::Path::to_path_buf))
    else {
        return;
    };
    let occupied = items
        .iter()
        .map(|item| item.label.clone())
        .collect::<vize_shared_lib::FxHashSet<_>>();
    let (start_line, start_character) = offset_to_position(&ctx.content, tag.start);
    let (end_line, end_character) = offset_to_position(&ctx.content, tag.end);
    let range = Range::new(
        Position::new(start_line, start_character),
        Position::new(end_line, end_character),
    );
    for uri in ctx.state.workspace_project_file_uris().await {
        if uri == *ctx.uri || !uri.path().ends_with(".vue") || uri.path().ends_with(".art.vue") {
            continue;
        }
        let Ok(path) = uri.to_file_path() else {
            continue;
        };
        let Some(stem) = path.file_stem().and_then(|name| name.to_str()) else {
            continue;
        };
        let name = crate::ide::auto_import::pascal_case(stem);
        if imports.declares(&name)
            || !name
                .chars()
                .next()
                .is_some_and(oxc_syntax::identifier::is_identifier_start)
            || !name.chars().all(oxc_syntax::identifier::is_identifier_part)
        {
            continue;
        }
        if !component_matches_prefix(&name, tag.prefix) {
            continue;
        }
        let Some(source) = crate::ide::code_action::relative_specifier(&directory, &path) else {
            continue;
        };
        #[cfg(windows)]
        let source = source.replace('\\', "/");
        let Some(edit) = imports.edit(&name, &source, false) else {
            continue;
        };
        for label in [name.clone(), component_alias(&name).as_str().to_owned()] {
            if !label.starts_with(tag.prefix) || occupied.contains(&label) {
                continue;
            }
            items.push(CompletionItem {
                label: label.clone(),
                kind: Some(CompletionItemKind::CLASS),
                detail: Some(format!("Auto-import from {source}")),
                text_edit: Some(CompletionTextEdit::Edit(TextEdit {
                    range,
                    new_text: label,
                })),
                additional_text_edits: Some(vec![edit.clone()]),
                insert_text_format: Some(InsertTextFormat::PLAIN_TEXT),
                ..Default::default()
            });
        }
    }
}
