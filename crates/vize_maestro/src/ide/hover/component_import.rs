//! Hover presentation for imported Vue SFC component contracts.
#![cfg(feature = "native")]
#![expect(
    clippy::disallowed_types,
    clippy::disallowed_methods,
    clippy::disallowed_macros,
    reason = "tower_lsp::lsp_types payloads take std `String`, built with `to_string()` and `format!`"
)]

use std::path::Path;

use tower_lsp::lsp_types::{Hover, HoverContents, Position, Range, Url};

use super::HoverService;
use crate::ide::IdeContext;
use crate::ide::markup;

#[cfg(test)]
mod alias_tests;
mod fallback;
mod keys;
#[cfg(test)]
mod named_value_tests;
#[cfg(all(test, unix))]
mod open_alias_tests;
mod presentation;
pub(super) use fallback::vue_component_import_hover;
use keys::field_name as key;

pub(super) fn rewrite_vue_component_import_hover(
    ctx: &IdeContext<'_>,
    local_name: &str,
    hover: &mut Hover,
) {
    let HoverContents::Markup(ref mut content) = hover.contents else {
        return;
    };
    if !contains_generated_component_marker(&content.value) {
        return;
    }
    let Some(markdown) = component_contract_markdown(ctx, local_name) else {
        return;
    };
    content.value = markdown;
    if hover.range.is_none() {
        hover.range = authored_token_range(ctx);
    }
}

pub(crate) fn contains_generated_component_marker(markdown: &str) -> bool {
    markdown.contains("__vizeComponentMarker")
        || markdown.contains("__vizeRawProps")
        || markdown.contains("$ComponentConstructor")
        || markdown.contains("__vize_component__")
}

pub(super) fn component_contract_markdown(
    ctx: &IdeContext<'_>,
    local_name: &str,
) -> Option<String> {
    let (resolved_path, fields) = component_contract(ctx, local_name)?;
    Some(render_contract(local_name, &resolved_path, &fields))
}

pub(super) fn component_contract_markdown_at_path(
    ctx: &IdeContext<'_>,
    local_name: &str,
    path: &Path,
) -> Option<String> {
    let fields = component_fields(ctx, path)?;
    Some(render_contract(local_name, path, &fields))
}

fn render_contract(
    local_name: &str,
    resolved_path: &Path,
    fields: &[(&'static str, String)],
) -> String {
    let mut lines = vec![format!("const {local_name}: VueComponent")];
    if !fields.is_empty() {
        if let Some(header) = lines.first_mut() {
            header.push_str(" &");
        }
        lines.push("{".to_string());
        lines.extend(
            fields
                .iter()
                .map(|(name, value)| presentation::field(name, value)),
        );
        lines.push("}".to_string());
    }

    let mut markdown = markup::code_block("typescript", &lines.join("\n"));
    if let Some(file_name) = resolved_path.file_name().and_then(|name| name.to_str()) {
        markdown.push_str("\n\nVue component: ");
        markdown.push_str(file_name);
    }
    markdown
}

/// The same contract on one line, for a type inlay hint.
pub(crate) fn component_contract_inline(ctx: &IdeContext<'_>, local_name: &str) -> Option<String> {
    let (_, fields) = component_contract(ctx, local_name)?;
    if fields.is_empty() {
        return Some("VueComponent".to_string());
    }
    let fields = fields
        .iter()
        .map(|(name, value)| format!("{name}: {value}"))
        .collect::<Vec<_>>()
        .join("; ");
    Some(format!("VueComponent & {{ {fields} }}"))
}

fn component_contract(
    ctx: &IdeContext<'_>,
    local_name: &str,
) -> Option<(std::path::PathBuf, Vec<(&'static str, String)>)> {
    let resolved_path = imported_vue_component_path(ctx, local_name)?;
    let fields = component_fields(ctx, &resolved_path)?;
    Some((resolved_path, fields))
}

fn component_fields(
    ctx: &IdeContext<'_>,
    resolved_path: &Path,
) -> Option<Vec<(&'static str, String)>> {
    let source = component_source(ctx, resolved_path)?;
    let filename = resolved_path.to_string_lossy();
    let descriptor = ctx.state.component_descriptor(resolved_path, &source)?;
    let analysis = vize_atelier_sfc::croquis::analyze_sfc_descriptor_resolved(
        &descriptor,
        None,
        vize_atelier_sfc::croquis::SfcCroquisOptions::full(),
        ctx.state.options_api_enabled(),
        ctx.state.legacy_vue2_enabled(),
        &filename,
    );
    let macros = &analysis.croquis.macros;
    let fields = [
        ("props", props_contract(macros)),
        ("emits", emits_contract(macros)),
        ("slots", slots_contract(macros)),
        ("model", model_contract(macros)),
    ]
    .into_iter()
    .filter_map(|(name, value)| Some((name, value?)))
    .collect();
    Some(fields)
}

fn imported_vue_component_path(
    ctx: &IdeContext<'_>,
    local_name: &str,
) -> Option<std::path::PathBuf> {
    crate::ide::definition::component_import::resolve_component_value_file(ctx, local_name)
}

fn component_source(ctx: &IdeContext<'_>, path: &Path) -> Option<String> {
    if let Ok(uri) = Url::from_file_path(path)
        && let Some(source) = ctx.state.documents.text(&uri)
    {
        return Some(source);
    }
    // The editor may hold the same file under a symlinked path; its unsaved
    // buffer is still the authority over the saved disk text.
    let physical = ctx.state.canonical_editor_path(path);
    for uri in ctx.state.documents.uris().iter() {
        if let Ok(open) = uri.to_file_path()
            && ctx.state.canonical_editor_path(&open) == physical
            && let Some(source) = ctx.state.documents.text(uri)
        {
            return Some(source);
        }
    }
    std::fs::read_to_string(path).ok()
}

fn props_contract(macros: &vize_croquis::macros::MacroTracker) -> Option<String> {
    if let Some(type_args) = macros
        .define_props()
        .and_then(|call| call.type_args.as_ref())
    {
        return Some(compact_type_argument(type_args));
    }

    let props = macros.props();
    if props.is_empty() {
        return None;
    }

    let fields = props
        .iter()
        .map(|prop| {
            let optional = if prop.required { "" } else { "?" };
            let prop_type = prop.prop_type.as_deref().unwrap_or("unknown");
            format!("{}{optional}: {}", key(&prop.name), compact_type(prop_type))
        })
        .collect::<Vec<_>>()
        .join("; ");
    Some(format!("{{ {fields} }}"))
}

fn emits_contract(macros: &vize_croquis::macros::MacroTracker) -> Option<String> {
    if let Some(type_args) = macros
        .define_emits()
        .and_then(|call| call.type_args.as_ref())
    {
        return Some(compact_type_argument(type_args));
    }

    let emits = macros.emits();
    if emits.is_empty() {
        return None;
    }

    let fields = emits
        .iter()
        .map(|emit| {
            let payload = emit.payload_type.as_deref().unwrap_or("unknown[]");
            format!("{}: {}", key(&emit.name), compact_type(payload))
        })
        .collect::<Vec<_>>()
        .join("; ");
    Some(format!("{{ {fields} }}"))
}

fn slots_contract(macros: &vize_croquis::macros::MacroTracker) -> Option<String> {
    if let Some(type_args) = macros
        .define_slots()
        .and_then(|call| call.type_args.as_ref())
    {
        return Some(compact_type_argument(type_args));
    }

    let slots = macros.slots();
    if slots.is_empty() {
        return None;
    }

    let fields = slots
        .iter()
        .map(|slot| {
            let payload = slot
                .props_type
                .as_deref()
                .map(compact_type)
                .unwrap_or_else(|| "{}".to_string());
            format!("{}(props: {}): unknown", key(&slot.name), payload)
        })
        .collect::<Vec<_>>()
        .join("; ");
    Some(format!("{{ {fields} }}"))
}

fn model_contract(macros: &vize_croquis::macros::MacroTracker) -> Option<String> {
    let models = macros.models();
    if models.is_empty() {
        return None;
    }

    let fields = models
        .iter()
        .map(|model| {
            let model_type = model.model_type.as_deref().unwrap_or("unknown");
            format!(
                "{}: {}",
                keys::quoted_name(&model.name),
                compact_type(model_type)
            )
        })
        .collect::<Vec<_>>();

    Some(format!("{{ {} }}", fields.join("; ")))
}

fn compact_type(source: &str) -> String {
    let mut output = String::new();
    let mut pending_space = false;
    // A line break between type-literal members is their separator.
    let mut pending_line = false;
    let mut brackets = Vec::new();
    let mut cursor = 0;
    let bytes = source.as_bytes();

    while let Some(&byte) = bytes.get(cursor) {
        if byte.is_ascii_whitespace() {
            pending_space = !output.is_empty();
            let end = consume_while(source, cursor, u8::is_ascii_whitespace);
            pending_line |= pending_space
                && source
                    .get(cursor..end)
                    .is_some_and(|run| run.contains('\n'));
            cursor = end;
            continue;
        }
        if byte == b'/' && bytes.get(cursor + 1) == Some(&b'/') {
            cursor = consume_line_comment(source, cursor);
            continue;
        }
        if byte == b'/' && bytes.get(cursor + 1) == Some(&b'*') {
            cursor = consume_block_comment(source, cursor);
            continue;
        }
        if pending_space {
            if pending_line && brackets.last() == Some(&b'{') && separates_members(&output, byte) {
                output.push(';');
            }
            output.push(' ');
            pending_space = false;
        }
        pending_line = false;
        if matches!(byte, b'\'' | b'"' | b'`') {
            let end = consume_quoted(source, cursor, byte);
            output.push_str(source.get(cursor..end).unwrap_or_default());
            cursor = end;
            continue;
        }
        let Some(ch) = source.get(cursor..).and_then(|rest| rest.chars().next()) else {
            break;
        };
        match byte {
            b'{' | b'(' | b'[' | b'<' => brackets.push(byte),
            b'>' if output.ends_with('=') => {}
            b'}' | b')' | b']' | b'>' => {
                brackets.pop();
            }
            _ => {}
        }
        output.push(ch);
        cursor += ch.len_utf8();
    }

    output.trim().to_string()
}

/// Whether a line break between `output` and `next` ends a member.
fn separates_members(output: &str, next: u8) -> bool {
    let continues = |byte: u8| b"{;,|&:(<[=?".contains(&byte);
    !output.ends_with("=>")
        && !output.as_bytes().last().copied().is_some_and(continues)
        && !b"};,|&)]>=.?:".contains(&next)
}

fn compact_type_argument(source: &str) -> String {
    let compact = compact_type(source);
    compact
        .strip_prefix('<')
        .and_then(|body| body.strip_suffix('>'))
        .map(str::trim)
        .unwrap_or(&compact)
        .to_string()
}

fn consume_while(source: &str, start: usize, predicate: fn(&u8) -> bool) -> usize {
    let mut cursor = start;
    let bytes = source.as_bytes();
    while bytes.get(cursor).is_some_and(predicate) {
        cursor += 1;
    }
    cursor
}

fn consume_line_comment(source: &str, start: usize) -> usize {
    source
        .get(start + 2..)
        .and_then(|rest| rest.find('\n'))
        .map(|end| start + 2 + end)
        .unwrap_or(source.len())
}

fn consume_block_comment(source: &str, start: usize) -> usize {
    source
        .get(start + 2..)
        .and_then(|rest| rest.find("*/"))
        .map(|end| start + 2 + end + 2)
        .unwrap_or(source.len())
}

fn consume_quoted(source: &str, start: usize, quote: u8) -> usize {
    let bytes = source.as_bytes();
    let mut escaped = false;
    let mut cursor = start + 1;
    while let Some(&byte) = bytes.get(cursor) {
        if escaped {
            escaped = false;
        } else if byte == b'\\' {
            escaped = true;
        } else if byte == quote {
            return cursor + 1;
        }
        cursor += 1;
    }
    source.len()
}

pub(super) fn authored_token_range(ctx: &IdeContext<'_>) -> Option<Range> {
    let (start, end) =
        crate::ide::token_span_at_offset(&ctx.content, ctx.offset, HoverService::is_word_char)?;
    let (start_line, start_character) = crate::ide::offset_to_position(&ctx.content, start);
    let (end_line, end_character) = crate::ide::offset_to_position(&ctx.content, end);
    Some(Range::new(
        Position::new(start_line, start_character),
        Position::new(end_line, end_character),
    ))
}

#[cfg(test)]
mod tests {
    use super::compact_type;

    #[test]
    fn compact_type_preserves_literals_and_removes_comments() {
        assert_eq!(
            compact_type(
                r#"{
                    label: "a /* value */";
                    // hidden
                    count?: number
                }"#,
            ),
            r#"{ label: "a /* value */"; count?: number }"#
        );
    }

    #[test]
    fn compact_type_separates_members_split_by_line_breaks() {
        assert_eq!(
            compact_type(
                "{\n  /** The title. */\n  title: string\n  count?: number\n  item(props: {\n    row: number\n  }): any\n  (e: 'change'): void\n  kind:\n    | 'a'\n    | 'b'\n  map: Record<string,\n    number>\n  run: () =>\n    void\n}"
            ),
            "{ title: string; count?: number; item(props: { row: number }): any; (e: 'change'): void; kind: | 'a' | 'b'; map: Record<string, number>; run: () => void }"
        );
    }

    #[test]
    fn compact_type_argument_removes_only_the_outer_angle_pair() {
        assert_eq!(
            super::compact_type_argument("<Record<string, { value: number }>>"),
            "Record<string, { value: number }>"
        );
    }
}
