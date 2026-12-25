//! Indenting `<script>` / `<style>` block bodies for `vueIndentScriptAndStyle`.
//!
//! Indentation is a presentation choice everywhere except inside a template
//! literal, where every byte between the backticks is part of the string's
//! runtime value. Prefixing those continuation lines rewrote the emitted
//! string — a `ChartStyle.vue` that builds CSS gained two spaces on every
//! line, and the glyph corpus parse-preservation property caught it as a
//! changed `TemplateElement` (#3334). #3269 established the same guarantee for
//! template-position interpolations; this is the script-block half.

use crate::template::helpers::template_literal_state_after_line_from;
use vize_shared_lib::string_builder::TextBuf;

/// Write `content` into `output`, indenting each line with `indent` except
/// lines that continue a multi-line template literal, which are emitted
/// verbatim.
///
/// The opening line of a template literal is still indented: its leading
/// whitespace sits before the backtick and is not part of the string.
pub(super) fn write_indented_block(
    output: &mut TextBuf,
    content: &str,
    indent: &str,
    newline: &str,
) {
    write_indented_body(output, content, indent, newline, true);
}

/// Add outer indentation without interpreting another language's backticks.
pub(super) fn write_indented_plain_block(
    output: &mut TextBuf,
    content: &str,
    indent: &str,
    newline: &str,
) {
    write_indented_body(output, content, indent, newline, false);
}

fn write_indented_body(
    output: &mut TextBuf,
    content: &str,
    indent: &str,
    newline: &str,
    template_literals: bool,
) {
    let trimmed = content.trim_end_matches('\n').trim_end_matches('\r');
    let mut inside_template_literal = false;

    // Every terminator, LF, CRLF or a lone CR, becomes the configured newline:
    // a body kept as written may still use another ending than the layout.
    let lines = trimmed
        .split('\n')
        .flat_map(|line| line.strip_suffix('\r').unwrap_or(line).split('\r'));
    for line in lines {
        if !line.is_empty() && !inside_template_literal {
            output.push_str(indent);
        }
        output.push_str(line);
        output.push_str(newline);
        inside_template_literal = template_literals
            && template_literal_state_after_line_from(inside_template_literal, line);
    }
}

/// Trim a block body kept as written and remove the indentation its lines
/// share, so a body indented by an earlier pass is not indented again. Its
/// lines end with `newline`, the layout's terminator, whatever the source used.
///
/// The body is read as JavaScript: lines that continue a template literal
/// neither count toward the shared indentation nor lose it.
pub(super) fn kept_block_body(content: &str, newline: &str) -> vize_shared_lib::String {
    rebased_body(content, newline, true)
}

/// [`kept_block_body`] for a body that is not JavaScript (a style language or
/// a script in another language), where a backtick opens nothing and every line is rebased.
///
/// Only the indentation all lines share is removed. Trimming the body instead
/// dedents its first line alone, which re-nests indentation-based languages
/// (Sass, Stylus).
pub(super) fn kept_plain_body(content: &str, newline: &str) -> vize_shared_lib::String {
    rebased_body(content, newline, false)
}

/// A custom block body is an opaque payload the SFC parser hands to a loader
/// byte for byte, so only its blank edge lines are layout. Every line keeps
/// its indentation and its terminator as written: rebasing a Markdown body
/// turns an indented code block into a paragraph, and re-ending a CRLF body
/// rewrites the payload the loader reads.
pub(super) fn kept_opaque_body(content: &str) -> &str {
    content
        .get(first_line_start(content)..)
        .unwrap_or_default()
        .trim_end()
}

/// The start of the first non-blank line, so it keeps its indentation.
fn first_line_start(content: &str) -> usize {
    let is_terminator = |c: char| c == '\n' || c == '\r';
    content
        .find(|c: char| !c.is_whitespace())
        .and_then(|first| content.get(..first))
        .and_then(|blank| blank.rfind(is_terminator))
        .map_or(0, |terminator| terminator + 1)
}

fn rebased_body(content: &str, newline: &str, template_literals: bool) -> vize_shared_lib::String {
    let body = content
        .get(first_line_start(content)..)
        .unwrap_or_default()
        .trim_end();
    let lines = || {
        body.split('\n')
            .flat_map(|line| line.strip_suffix('\r').unwrap_or(line).split('\r'))
    };
    let mut shared: Option<&str> = None;
    let mut inside_template_literal = false;
    for line in lines() {
        let text = line.trim_start_matches([' ', '\t']);
        if !inside_template_literal && !text.is_empty() {
            let indent = line.strip_suffix(text).unwrap_or_default();
            shared = Some(shared.map_or(indent, |shared| {
                let common = shared
                    .bytes()
                    .zip(indent.bytes())
                    .take_while(|(a, b)| a == b)
                    .count();
                shared.get(..common).unwrap_or_default()
            }));
        }
        inside_template_literal = template_literals
            && template_literal_state_after_line_from(inside_template_literal, line);
    }
    let shared = shared.unwrap_or_default();
    let mut output = vize_shared_lib::String::with_capacity(body.len());
    let mut inside_template_literal = false;
    for (index, line) in lines().enumerate() {
        if index > 0 {
            output.push_str(newline);
        }
        if inside_template_literal {
            output.push_str(line);
        } else {
            output.push_str(line.strip_prefix(shared).unwrap_or(line));
        }
        inside_template_literal = template_literals
            && template_literal_state_after_line_from(inside_template_literal, line);
    }
    output
}

#[cfg(test)]
mod tests {
    use super::{kept_block_body, write_indented_block};

    fn indent(content: &str) -> vize_shared_lib::String {
        indent_with(content, b"\n")
    }

    fn indent_with(content: &str, newline: &[u8]) -> vize_shared_lib::String {
        let mut output = vize_shared_lib::string_builder::TextBuf::new();
        let newline = core::str::from_utf8(newline).unwrap();
        write_indented_block(&mut output, content, "  ", newline);
        output.into_compact()
    }

    #[test]
    fn ordinary_lines_are_indented() {
        assert_eq!(
            indent("const a = 1\nconst b = 2\n"),
            "  const a = 1\n  const b = 2\n"
        );
    }

    #[test]
    fn template_literal_continuation_lines_stay_verbatim() {
        // The line opening the literal is indented (that whitespace precedes
        // the backtick); every line inside it must be emitted untouched, or
        // the string's runtime value changes.
        let source = "const css = `\nbody {\n  color: red;\n}\n`\n";
        assert_eq!(
            indent(source),
            "  const css = `\nbody {\n  color: red;\n}\n`\n"
        );
    }

    #[test]
    fn indentation_resumes_after_the_literal_closes() {
        let source = "const a = `\nx\n`\nconst b = 2\n";
        assert_eq!(indent(source), "  const a = `\nx\n`\n  const b = 2\n");
    }

    #[test]
    fn escaped_backticks_do_not_toggle_the_literal() {
        let source = "const a = '\\`'\nconst b = 2\n";
        assert_eq!(indent(source), "  const a = '\\`'\n  const b = 2\n");
    }

    #[test]
    fn nested_literals_close_correctly() {
        // A literal opened and closed on one line leaves the state clean.
        let source = "const a = `x`\nconst b = 2\n";
        assert_eq!(indent(source), "  const a = `x`\n  const b = 2\n");
    }

    #[test]
    fn blank_lines_are_never_indented() {
        assert_eq!(indent("a\n\nb\n"), "  a\n\n  b\n");
    }

    #[test]
    fn crlf_content_emits_the_configured_newline_once() {
        // The '\r' left behind by splitting on '\n' must not survive, or a
        // CRLF newline would double it into "\r\r\n".
        assert_eq!(
            indent_with("const a = 1\r\nconst b = 2\r\n", b"\r\n"),
            "  const a = 1\r\n  const b = 2\r\n"
        );
        assert_eq!(
            indent_with("const a = 1\r\nconst b = 2\r\n", b"\n"),
            "  const a = 1\n  const b = 2\n"
        );
    }

    #[test]
    fn kept_template_literal_bytes_reach_a_fixed_point() {
        let source = "const css = `\nbody {\n  color: red;\n}\n`\nconst x = ;\n";
        let first = indent(&kept_block_body(source, "\n"));
        let second = indent(&kept_block_body(&first, "\n"));
        assert_eq!(second, first);
    }
}
