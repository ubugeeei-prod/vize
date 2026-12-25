//! Eager completion edits use the same authored SFC and import-literal rules
//! as the auto-import action. The native checker keeps its own edits.
#![expect(
    clippy::disallowed_types,
    clippy::disallowed_methods,
    clippy::disallowed_macros,
    reason = "LSP completion edits own standard String values"
)]

use crate::ide::{IdeContext, offset_to_position};
use std::collections::HashSet;
use tower_lsp::lsp_types::{CompletionItem, CompletionTextEdit, Position, Range, TextEdit};

pub(super) const RESOLVE_DATA: &str = "vizeCompletion";

// Native edits can be withheld from authored coordinates during display.
// Their presence still prevents a fallback snippet from taking ownership.
fn has_native_insertion(item: &CompletionItem) -> bool {
    item.data
        .as_ref()
        .and_then(|data| data.get(RESOLVE_DATA)?.get("item"))
        .is_some_and(|raw| {
            ["insertText", "textEdit", "additionalTextEdits"]
                .into_iter()
                .any(|key| raw.get(key).is_some_and(|value| !value.is_null()))
        })
}

pub(super) struct ImportContext {
    bound: HashSet<String>,
    position: Position,
    prefix: String,
    suffix: String,
    newline: &'static str,
    in_import: bool,
}

impl ImportContext {
    pub(super) fn new(
        ctx: &IdeContext<'_>,
        script_setup: bool,
        create_setup: bool,
    ) -> Option<Self> {
        let descriptor = ctx.descriptor()?;
        let newline = if ctx.content.contains("\r\n") {
            "\r\n"
        } else {
            "\n"
        };
        let mut bound = HashSet::new();
        let mut in_import = false;
        for (script, setup) in [
            (descriptor.script.as_ref(), false),
            (descriptor.script_setup.as_ref(), true),
        ] {
            let Some(script) = script else { continue };
            if setup && !script_setup {
                continue;
            }
            let mut analyzer = vize_semantic::Drawer::with_options(vize_semantic::DrawerOptions {
                analyze_script: true,
                ..Default::default()
            });
            if setup {
                analyzer.analyze_script_setup(&script.content);
            } else {
                analyzer.analyze_script_plain(&script.content);
            }
            let croquis = analyzer.finish();
            bound.extend(
                croquis
                    .bindings
                    .bindings
                    .keys()
                    .map(|name| name.to_string()),
            );
            if ctx.offset >= script.loc.start && ctx.offset <= script.loc.end {
                let offset = (ctx.offset - script.loc.start) as u32;
                let allocator = oxc_allocator::Allocator::default();
                let source_type = if matches!(script.lang.as_deref(), Some("jsx" | "tsx")) {
                    oxc_span::SourceType::tsx()
                } else {
                    oxc_span::SourceType::ts()
                };
                let parsed =
                    oxc_parser::Parser::new(&allocator, &script.content, source_type).parse();
                in_import = parsed.program.body.iter().any(|statement| {
                    matches!(
                        statement,
                        oxc_ast::ast::Statement::ImportDeclaration(import)
                            if import.span.start <= offset && offset <= import.span.end
                    )
                });
                bound.extend(
                    croquis
                        .scopes
                        .bindings_visible_at(offset)
                        .into_iter()
                        .map(|(name, _, _)| name.to_owned()),
                );
            }
        }
        let script = if script_setup {
            descriptor.script_setup.as_ref()
        } else {
            descriptor.script.as_ref()
        };
        let (offset, prefix, suffix) = if let Some(script) = script {
            let leading = script
                .content
                .strip_prefix("\r\n")
                .or_else(|| script.content.strip_prefix('\n'))
                .map_or(0, |rest| script.content.len() - rest.len());
            (
                script.loc.start + leading,
                if leading == 0 {
                    newline.into()
                } else {
                    String::new()
                },
                String::new(),
            )
        } else if create_setup {
            let language = descriptor
                .script
                .as_ref()
                .and_then(|script| script.lang.as_deref());
            let language =
                language.map_or(String::new(), |language| format!(" lang=\"{language}\""));
            (
                0,
                format!("<script setup{language}>{newline}"),
                format!("</script>{newline}{newline}"),
            )
        } else {
            return None;
        };
        let (line, character) = offset_to_position(&ctx.content, offset);
        Some(Self {
            bound,
            position: Position::new(line, character),
            prefix,
            suffix,
            newline,
            in_import,
        })
    }

    pub(super) fn declares(&self, name: &str) -> bool {
        self.bound.contains(name)
    }

    pub(super) fn edit(&self, name: &str, source: &str, named: bool) -> Option<TextEdit> {
        if self.declares(name) {
            return None;
        }
        let mut statement = self.prefix.clone();
        if named {
            statement.push_str(&format!("import {{ {name} }} from "));
        } else {
            statement.push_str(&format!("import {name} from "));
        }
        crate::ide::code_action::push_import_specifier(&mut statement, source);
        statement.push(';');
        statement.push_str(self.newline);
        statement.push_str(&self.suffix);
        Some(TextEdit {
            range: Range::new(self.position, self.position),
            new_text: statement,
        })
    }
}

pub(super) fn add_vue_import_edits(
    ctx: &IdeContext<'_>,
    script_setup: bool,
    items: &mut [CompletionItem],
) {
    if super::script::completes_a_member(&ctx.content, ctx.offset) {
        return;
    }
    let line = ctx
        .content
        .get(..ctx.offset)
        .unwrap_or_default()
        .rsplit('\n')
        .next()
        .unwrap_or_default();
    if line.trim_start().starts_with("import ") {
        return;
    }
    let Some(imports) = ImportContext::new(ctx, script_setup, false) else {
        return;
    };
    if imports.in_import {
        return;
    }
    let word = completed_word_range(ctx);
    let api = super::script::composition_api_completions();
    let macros = if script_setup {
        super::script::macro_completions()
    } else {
        Vec::new()
    };
    for item in items {
        // An empty setup can receive Vue's ambient macro value from the
        // checker. Supply the Vue snippet only when no authored binding or
        // native insertion edit owns that name; keep ranking and resolve data.
        if !imports.declares(&item.label)
            && item.insert_text.is_none()
            && item.text_edit.is_none()
            && item.additional_text_edits.is_none()
            && !has_native_insertion(item)
            && let Some(snippet) = macros.iter().find(|snippet| snippet.label == item.label)
        {
            item.insert_text = snippet.insert_text.clone();
            item.insert_text_format = snippet.insert_text_format;
        }
        if item.additional_text_edits.is_none()
            && api.iter().any(|candidate| candidate.label == item.label)
            && let Some(edit) = imports.edit(&item.label, "vue", true)
        {
            attach_import_edit(item, edit, word);
        }
    }
}

fn completed_word_range(ctx: &IdeContext<'_>) -> Option<Range> {
    let before = ctx.content.get(..ctx.offset)?;
    let start = before
        .char_indices()
        .rev()
        .find(|(_, ch)| !oxc_syntax::identifier::is_identifier_part(*ch))
        .map_or(0, |(offset, ch)| offset + ch.len_utf8());
    let end = ctx.offset
        + ctx
            .content
            .get(ctx.offset..)?
            .chars()
            .take_while(|ch| oxc_syntax::identifier::is_identifier_part(*ch))
            .map(char::len_utf8)
            .sum::<usize>();
    let (line, character) = offset_to_position(&ctx.content, start);
    let (end_line, end_character) = offset_to_position(&ctx.content, end);
    Some(Range::new(
        Position::new(line, character),
        Position::new(end_line, end_character),
    ))
}

fn attach_import_edit(item: &mut CompletionItem, edit: TextEdit, word: Option<Range>) {
    // A completion at the first script token shares the import's start. Keep
    // the import and replacement in one primary edit, as required by LSP.
    match &mut item.text_edit {
        Some(CompletionTextEdit::Edit(primary)) if primary.range.start == edit.range.start => {
            primary.new_text.insert_str(0, &edit.new_text);
            return;
        }
        Some(CompletionTextEdit::InsertAndReplace(primary))
            if primary.insert.start == edit.range.start
                && primary.replace.start == edit.range.start =>
        {
            primary.new_text.insert_str(0, &edit.new_text);
            return;
        }
        None => {
            if let Some(range) = word
                && range.start == edit.range.start
            {
                let mut text = edit.new_text;
                text.push_str(item.insert_text.as_deref().unwrap_or(&item.label));
                item.text_edit = Some(CompletionTextEdit::Edit(TextEdit {
                    range,
                    new_text: text,
                }));
                return;
            }
        }
        _ => {}
    }
    item.additional_text_edits = Some(vec![edit]);
}
