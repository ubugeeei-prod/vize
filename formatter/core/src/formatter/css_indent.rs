//! CSS body indentation respects the tokenizer's complete token boundaries.

use vize_ir_l1::css::CssIndentLines;
use vize_shared_lib::String;
use vize_shared_lib::string_builder::TextBuf;

pub(super) fn write_indented_body(
    output: &mut TextBuf,
    content: &str,
    indent: &str,
    newline: &str,
) {
    let body = content.trim_end_matches(['\n', '\r']);
    for line in CssIndentLines::new(body) {
        if !line.text().is_empty() && !line.is_token_continuation() {
            output.push_str(indent);
        }
        output.push_str(line.text());
        output.push_str(newline);
    }
}

/// Remove shared presentation indentation from code, preserving token bytes.
pub(super) fn kept_body(content: &str, newline: &str) -> String {
    let start = content
        .find(|c: char| !c.is_whitespace())
        .and_then(|first| content.get(..first))
        .and_then(|blank| blank.rfind(['\n', '\r']))
        .map_or(0, |terminator| terminator + 1);
    let body = content.get(start..).unwrap_or_default().trim_end();
    // The first line starts outside every token. If it is already at column
    // zero, no line can share a removable prefix, so ownership is irrelevant.
    if !body.starts_with([' ', '\t']) {
        return unrebased_body(body, newline);
    }
    let mut shared: Option<&str> = None;
    let mut has_token_continuation = false;
    for line in CssIndentLines::new(body) {
        has_token_continuation |= line.is_token_continuation();
        let text = line.text().trim_start_matches([' ', '\t']);
        if !line.is_token_continuation() && !text.is_empty() {
            let indent = line.text().strip_suffix(text).unwrap_or_default();
            shared = Some(shared.map_or(indent, |shared| {
                let common = shared
                    .bytes()
                    .zip(indent.bytes())
                    .take_while(|(a, b)| a == b)
                    .count();
                shared.get(..common).unwrap_or_default()
            }));
            if shared == Some("") {
                break;
            }
        }
    }
    let shared = shared.unwrap_or_default();
    if shared.is_empty() || !has_token_continuation {
        // A nonempty prefix reaches here only after a complete token scan
        // proved that every line can lose that prefix without changing data.
        return copy_rebased_lines(body, newline, shared);
    }
    let mut output = String::with_capacity(body.len());
    for (index, line) in CssIndentLines::new(body).enumerate() {
        if index > 0 {
            output.push_str(newline);
        }
        if line.is_token_continuation() {
            output.push_str(line.text());
        } else {
            output.push_str(line.text().strip_prefix(shared).unwrap_or(line.text()));
        }
    }
    output
}

fn unrebased_body(body: &str, newline: &str) -> String {
    copy_rebased_lines(body, newline, "")
}

fn copy_rebased_lines(body: &str, newline: &str, shared: &str) -> String {
    let mut output = String::with_capacity(body.len());
    let lines = body
        .split('\n')
        .flat_map(|line| line.strip_suffix('\r').unwrap_or(line).split('\r'));
    for (index, line) in lines.enumerate() {
        if index > 0 {
            output.push_str(newline);
        }
        output.push_str(line.strip_prefix(shared).unwrap_or(line));
    }
    output
}
