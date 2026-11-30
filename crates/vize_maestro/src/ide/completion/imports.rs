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
use tower_lsp::lsp_types::{CompletionItem, Position, Range, TextEdit};

pub(super) struct ImportContext {
    bound: HashSet<String>,
    position: Position,
    prefix: String,
    suffix: String,
    newline: &'static str,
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
        for (script, setup) in [
            (descriptor.script.as_ref(), false),
            (descriptor.script_setup.as_ref(), true),
        ] {
            let Some(script) = script else { continue };
            let mut analyzer = vize_croquis::Drawer::with_options(vize_croquis::DrawerOptions {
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
    let api = super::script::composition_api_completions();
    for item in items {
        if item.additional_text_edits.is_none()
            && api.iter().any(|candidate| candidate.label == item.label)
            && let Some(edit) = imports.edit(&item.label, "vue", true)
        {
            item.additional_text_edits = Some(vec![edit]);
        }
    }
}
