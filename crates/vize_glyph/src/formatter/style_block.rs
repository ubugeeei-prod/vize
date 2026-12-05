use super::{
    block_indent, css_indent, opening_tag, write_attr, write_authored_attrs, write_remaining_attrs,
};
use crate::{error::FormatError, options::FormatOptions, style};
use vize_l0::ToCompactString;
use vize_l0::string_builder::TextBuf;

pub(super) fn write_style_block(
    output: &mut TextBuf,
    block: &super::SfcBlock<'_>,
    options: &FormatOptions,
    source: &str,
) -> Result<(), FormatError> {
    let is_plain_css = vize_l1::container::lang::is_css_style(block.lang());
    let opening_tag = opening_tag::raw_templated_opening_tag(source, &block.loc);
    let content = opening_tag::content_after_opening_tag(
        source,
        &block.loc,
        block.content.as_ref(),
        opening_tag.as_ref(),
    );
    let kept = || {
        if options.vue_indent_script_and_style {
            if is_plain_css {
                css_indent::kept_body(content, options.newline_string())
            } else {
                block_indent::kept_block_body(content, options.newline_string())
            }
        } else {
            block_indent::kept_plain_body(content, options.newline_string())
        }
    };
    let formatted_content = if is_plain_css {
        if options.vue_indent_script_and_style {
            // Comments keep their authored indentation, so an indented body
            // is formatted from its dedented form.
            let kept = kept();
            style::format_style_content(kept.as_str(), options).unwrap_or(kept)
        } else {
            // Only a body the CSS formatter declines is kept.
            style::format_style_content(content, options).unwrap_or_else(|_| kept())
        }
    } else if scss_or_less(block.lang()) {
        let kept = kept();
        let content = kept.as_str();
        let requoted = options
            .normalize_css_quotes
            .then(|| style::requote_preprocessor_strings(content, options));
        let content = requoted.as_deref().unwrap_or(content);
        options
            .reindent_preprocessor_styles
            .then(|| style::reindent_preprocessor(content, options))
            .flatten()
            .unwrap_or_else(|| content.to_compact_string())
    } else {
        kept()
    };

    if let Some(opening_tag) = &opening_tag {
        opening_tag::write_raw(output, opening_tag);
    } else {
        output.push_str("<style");
        if !write_authored_attrs(output, &block.attrs, source, &block.loc, options) {
            if block.has_attr("scoped") {
                write_attr(output, "scoped", None);
            }
            if let Some(lang) = block.lang() {
                write_attr(output, "lang", Some(lang));
            }
            write_remaining_attrs(output, &block.attrs, &["scoped", "lang"]);
        }
        output.push('>');
    }
    // An empty block (for example one that only carries `src`) stays empty on
    // one line, as Prettier prints it.
    if content.trim().is_empty() {
        output.push_str("</style>");
        return Ok(());
    }
    output.push_str(options.newline_string());

    if options.vue_indent_script_and_style {
        let write_indented = if is_plain_css {
            css_indent::write_indented_body
        } else {
            block_indent::write_indented_block
        };
        write_indented(
            output,
            formatted_content.as_str(),
            options.indent_str(),
            options.newline_string(),
        );
    } else {
        output.push_str(&formatted_content);
        if !formatted_content.ends_with(options.newline_string()) {
            output.push_str(options.newline_string());
        }
    }

    output.push_str("</style>");
    Ok(())
}

/// Sass (SCSS syntax) and Less share CSS string and comment syntax; the
/// indented Sass and Stylus dialects are left alone, as Prettier does.
fn scss_or_less(lang: Option<&str>) -> bool {
    matches!(
        vize_l1::container::lang::style_lang(lang),
        Ok(vize_l1::container::lang::StyleLanguage::Scss
            | vize_l1::container::lang::StyleLanguage::Less)
    )
}
