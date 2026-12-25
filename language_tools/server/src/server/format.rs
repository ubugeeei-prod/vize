//! Document formatting support.
//!
//! Provides SFC document formatting via the vize_formatter formatter.

#[cfg(all(test, feature = "glyph"))]
mod vite_whitespace;

#[cfg(all(test, feature = "glyph"))]
mod custom_blocks;

#[cfg(feature = "glyph")]
mod blocks;
#[cfg(feature = "glyph")]
mod on_type;
#[cfg(feature = "glyph")]
mod range;

#[cfg(feature = "glyph")]
pub(crate) use on_type::format_on_type_with_context;
#[cfg(all(test, feature = "glyph"))]
pub(crate) use on_type::format_on_type_with_template_whitespace;
#[cfg(feature = "glyph")]
pub(crate) use range::format_range_with_context;
#[cfg(all(test, feature = "glyph"))]
pub(crate) use range::format_range_with_template_whitespace;

#[cfg(feature = "glyph")]
use tower_lsp::lsp_types::{Position, Range, TextEdit};

/// Complete formatting policy from one validated project snapshot.
#[cfg(feature = "glyph")]
pub(crate) struct FormatterContext {
    pub(crate) options: vize_formatter::FormatOptions,
    pub(crate) sorting: Option<vize_formatter::ImportSortOptions>,
    pub(crate) preserve_template_whitespace: bool,
}

#[cfg(feature = "glyph")]
impl FormatterContext {
    fn formatter<'a>(
        &'a self,
        allocator: &'a vize_formatter::Allocator,
        vue_version: vize_formatter::VueVersion,
    ) -> vize_formatter::GlyphFormatter<'a> {
        vize_formatter::GlyphFormatter::new_with_vue_version(&self.options, allocator, vue_version)
            .with_sort_imports(self.sorting.as_ref())
            .with_template_whitespace_preserved(self.preserve_template_whitespace)
    }

    #[cfg(test)]
    fn without_sorting(options: &vize_formatter::FormatOptions, preserve: bool) -> Self {
        Self {
            options: options.clone(),
            sorting: None,
            preserve_template_whitespace: preserve,
        }
    }
}

/// Format a document and return TextEdits for the LSP client.
///
/// Returns `Some(vec![])` if no changes needed, `Some(vec![edit])` with the
/// full-document replacement, or `None` on formatting error.
#[cfg(feature = "glyph")]
#[cfg(test)]
pub(crate) fn format_document(
    content: &str,
    options: &vize_formatter::FormatOptions,
    vue_version: vize_formatter::VueVersion,
) -> Option<Vec<TextEdit>> {
    format_document_with_template_whitespace(content, options, vue_version, false)
}

#[cfg(feature = "glyph")]
#[cfg(test)]
pub(crate) fn format_document_with_template_whitespace(
    content: &str,
    options: &vize_formatter::FormatOptions,
    vue_version: vize_formatter::VueVersion,
    preserve_template_whitespace: bool,
) -> Option<Vec<TextEdit>> {
    format_document_with_context(
        content,
        &FormatterContext::without_sorting(options, preserve_template_whitespace),
        vue_version,
    )
}

#[cfg(feature = "glyph")]
pub(crate) fn format_document_with_context(
    content: &str,
    context: &FormatterContext,
    vue_version: vize_formatter::VueVersion,
) -> Option<Vec<TextEdit>> {
    let allocator = vize_formatter::Allocator::with_capacity(content.len());

    let formatted = match context.formatter(&allocator, vue_version).format(content) {
        Ok(result) => result,
        Err(_) => return None,
    };

    Some(whole_document_edit(
        content,
        &formatted.code,
        formatted.changed,
    ))
}

/// Format a TSRX module's host TypeScript and L1 markup regions.
/// `None` when the module has a syntax error.
#[cfg(feature = "glyph")]
pub(crate) fn format_tsrx_document_with_context(
    content: &str,
    context: &FormatterContext,
) -> Option<Vec<TextEdit>> {
    let allocator = vize_formatter::Allocator::with_capacity(content.len());
    let code = vize_formatter::format_tsrx(
        content,
        &context.options,
        &allocator,
        context.sorting.as_ref(),
    )
    .ok()?;
    Some(whole_document_edit(
        content,
        &code,
        code.as_str() != content,
    ))
}

/// No edit for unchanged text, else one edit replacing the whole document.
#[cfg(feature = "glyph")]
fn whole_document_edit(content: &str, code: &str, changed: bool) -> Vec<TextEdit> {
    if !changed {
        return vec![];
    }
    vec![TextEdit {
        range: Range {
            start: Position::new(0, 0),
            end: eof_position(content),
        },
        #[expect(
            clippy::disallowed_methods,
            reason = "lsp_types fields store std String"
        )]
        new_text: code.to_string(),
    }]
}

#[cfg(feature = "glyph")]
fn eof_position(content: &str) -> Position {
    let mut line = 0u32;
    let mut character = 0u32;
    let mut chars = content.chars().peekable();

    while let Some(ch) = chars.next() {
        if ch == '\r' && chars.peek() == Some(&'\n') {
            continue;
        }
        if ch == '\n' {
            line += 1;
            character = 0;
            continue;
        }
        character += ch.len_utf16() as u32;
    }

    Position::new(line, character)
}

// `insta`'s snapshot macros expand through the disallowed `std::format!`; the
// expansion is inside `insta`, so only an allow at the test module can silence
// it. See CONTRIBUTING.md, "Snapshot assertions in test targets".
#[expect(
    clippy::disallowed_macros,
    reason = "lsp_types fields store std String"
)]
#[cfg(all(test, feature = "glyph"))]
mod tests {
    use super::{eof_position, format_document};
    use crate::server::ServerState;
    use tower_lsp::lsp_types::Position;

    #[test]
    fn format_document_is_idempotent() {
        let source = "<template>\n<div>hello</div>\n</template>\n";
        let options = vize_formatter::FormatOptions::default();

        let result = format_document(source, &options, vize_formatter::VueVersion::V3);
        assert!(result.is_some());
        let edits = result.unwrap();
        assert!(!edits.is_empty(), "expected edits on first format");

        let formatted = &edits[0].new_text;
        let result2 = format_document(formatted, &options, vize_formatter::VueVersion::V3);
        assert!(result2.is_some());
        let edits2 = result2.unwrap();
        assert!(
            edits2.is_empty(),
            "expected no edits on second format (idempotent)"
        );
    }

    #[test]
    fn format_document_returns_edit_for_unformatted() {
        let source = "<template>\n<div>hello</div>\n</template>\n";
        let options = vize_formatter::FormatOptions::default();
        let result = format_document(source, &options, vize_formatter::VueVersion::V3);
        assert!(result.is_some());
        let edits = result.unwrap();
        if !edits.is_empty() {
            assert_eq!(edits.len(), 1);
            let edit = &edits[0];
            assert_eq!(edit.range.start, Position::new(0, 0));
            insta::assert_debug_snapshot!(edits);
        }
    }

    #[test]
    fn format_document_respects_options() {
        let source = "<script>\nconst x = 1;\n</script>\n";
        let options = vize_formatter::FormatOptions {
            semi: false,
            ..Default::default()
        };
        let result = format_document(source, &options, vize_formatter::VueVersion::V3);
        assert!(result.is_some());
        let edits = result.unwrap();
        if !edits.is_empty() {
            insta::assert_snapshot!(edits[0].new_text.as_str());
        }
    }

    #[test]
    fn format_document_edit_covers_full_range() {
        let source = "<template>\n<div   class=\"a\"   id=\"b\" >\nhello\n</div>\n</template>\n";
        let options = vize_formatter::FormatOptions::default();
        let result = format_document(source, &options, vize_formatter::VueVersion::V3);
        assert!(result.is_some());
        let edits = result.unwrap();
        if !edits.is_empty() {
            let edit = &edits[0];
            assert_eq!(edit.range.start, Position::new(0, 0));
            assert_eq!(edit.range.end, eof_position(source));
        }
    }

    #[test]
    fn format_document_edit_uses_real_eof_for_trailing_newline() {
        let source = "<template>\n<div>hello</div>\n</template>\n";
        let options = vize_formatter::FormatOptions::default();
        let result = format_document(source, &options, vize_formatter::VueVersion::V3);
        assert!(result.is_some());
        let edits = result.unwrap();
        if !edits.is_empty() {
            assert_eq!(edits[0].range.end, Position::new(3, 0));
        }
    }

    #[test]
    fn format_document_edit_uses_utf16_columns() {
        let source = "<template><div>😀</div></template>";
        let options = vize_formatter::FormatOptions::default();
        let result = format_document(source, &options, vize_formatter::VueVersion::V3);
        assert!(result.is_some());
        let edits = result.unwrap();
        if !edits.is_empty() {
            assert_eq!(edits[0].range.end, Position::new(0, 34));
        }
    }

    #[test]
    fn format_document_with_single_quote() {
        let source = "<script>\nconst x = \"hello\";\n</script>\n";
        let options = vize_formatter::FormatOptions {
            single_quote: true,
            ..Default::default()
        };
        let result = format_document(source, &options, vize_formatter::VueVersion::V3);
        assert!(result.is_some());
        let edits = result.unwrap();
        if !edits.is_empty() {
            insta::assert_debug_snapshot!(edits);
        }
    }

    #[test]
    fn format_document_with_config_loaded_from_state() {
        let state = ServerState::new();
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(
            dir.path().join("vite.config.mjs"),
            r#"export default { vue: { "formatter": { "singleQuote": true } } };"#,
        )
        .unwrap();
        state.load_workspace_config(dir.path());

        let options = state.get_format_options();
        assert!(options.single_quote);

        let source = "<script>\nconst x = \"hello\";\n</script>\n";
        let result = format_document(source, &options, vize_formatter::VueVersion::V3);
        assert!(result.is_some());
        let edits = result.unwrap();
        if !edits.is_empty() {
            insta::assert_debug_snapshot!(edits);
        }
    }
}
