//! Script and style definition lookup.
//!
//! Handles go-to-definition within script blocks and v-bind() in styles.
#![expect(
    clippy::disallowed_methods,
    reason = "`to_string()` builds the std `String` values tower_lsp::lsp_types payloads take"
)]

use tower_lsp::lsp_types::{GotoDefinitionResponse, Location, Position, Range};

use super::{
    IdeContext,
    bindings::{BindingKind, BindingLocation},
    helpers,
};
use crate::virtual_code::BlockType;
use vize_shared_lib::cstr;

/// Find definition for a symbol in script context.
pub(crate) fn definition_in_script(ctx: &IdeContext) -> Option<GotoDefinitionResponse> {
    if ctx.uri.path().ends_with(".art.vue")
        && let Some(source) =
            crate::ide::musea::define_art_source_at_offset(&ctx.content, ctx.uri, ctx.offset)
        && let Some(target) = crate::ide::musea::resolve_define_art_source(ctx.uri, &source.source)
        && let Ok(uri) = tower_lsp::lsp_types::Url::from_file_path(target)
    {
        return Some(GotoDefinitionResponse::Scalar(Location {
            uri,
            range: Range {
                start: Position {
                    line: 0,
                    character: 0,
                },
                end: Position {
                    line: 0,
                    character: 0,
                },
            },
        }));
    }

    let word = helpers::get_script_identifier_at_offset(&ctx.content, ctx.offset)?;

    if word.is_empty() {
        return None;
    }

    let descriptor = ctx.descriptor()?;

    let is_setup = matches!(ctx.block_type, Some(BlockType::ScriptSetup));

    let script_block = if is_setup {
        descriptor.script_setup.as_ref()
    } else {
        descriptor.script.as_ref()
    };

    // A member name never refers to a same-spelled local binding; only the
    // type service can resolve it. `this.name` still reaches the analyzed
    // Options API and class members below.
    let receiver = crate::ide::script_identifier::member_receiver(&ctx.content, ctx.offset);
    if let Some(script) = script_block
        && ctx
            .offset
            .checked_sub(script.loc.start)
            .is_some_and(|offset| {
                super::script_literals::offset_is_in_literal_text(script.content.as_ref(), offset)
            })
    {
        return None;
    }
    if let Some(script) = script_block
        && receiver.is_none()
    {
        let content = script.content.as_ref();
        if let Some(binding_loc) = find_binding_location_raw(content, &word) {
            let sfc_offset = script.loc.start + binding_loc.offset;
            let (line, character) = helpers::offset_to_position(&ctx.content, sfc_offset);

            return Some(GotoDefinitionResponse::Scalar(Location {
                uri: ctx.uri.clone(),
                range: Range {
                    start: Position { line, character },
                    end: Position {
                        line,
                        character: character + word.encode_utf16().count() as u32,
                    },
                },
            }));
        }
    }

    // Options API object bindings (when enabled) and class-component members
    // (always, auto-detected by shape) resolve through Croquis analysis.
    if receiver.is_none_or(|receiver| receiver == "this")
        && let Some(location) = find_analyzed_binding_location(ctx, &word)
    {
        return Some(GotoDefinitionResponse::Scalar(location));
    }

    None
}

/// Find a binding location from Croquis analysis.
///
/// Resolves three families of `<script>` template bindings:
/// - opt-in Options API spans (`data`/`computed`/`methods`/`props`/`inject`),
///   gated on [`ServerState::options_api_enabled`];
/// - class-component members (vue-class-component / vue-property-decorator),
///   which Croquis records shape-based with **no flag** — so they resolve in
///   plain Vue 3 projects that never enable the Options API mode.
///
/// Returns `None` for ordinary `<script setup>` files without either signal,
/// leaving the raw-text binding lookup untouched.
pub(crate) fn find_analyzed_binding_location(ctx: &IdeContext, word: &str) -> Option<Location> {
    use vize_compiler_sfc::croquis::{
        SfcCroquisOptions, analyze_sfc_descriptor_with_context,
        analyze_sfc_descriptor_with_context_legacy_vue2,
        analyze_sfc_descriptor_with_context_options_api,
    };
    use vize_semantic::ComponentShape;

    let descriptor = ctx.descriptor()?;

    let croquis_options = SfcCroquisOptions::full();
    let options_api = ctx.state.options_api_enabled();
    let analysis = if ctx.state.legacy_vue2_enabled() {
        analyze_sfc_descriptor_with_context_legacy_vue2(descriptor, None, croquis_options)
    } else if options_api {
        analyze_sfc_descriptor_with_context_options_api(descriptor, None, croquis_options)
    } else {
        analyze_sfc_descriptor_with_context(descriptor, None, croquis_options)
    };

    // Class-component members are collected unconditionally (auto-detected by
    // AST shape); Options API object bindings only when the mode is enabled.
    // Without either signal, defer to the caller's raw-text lookup so plain
    // `<script setup>` go-to-definition keeps its existing behavior.
    let is_class = analysis.croquis.component_shape == ComponentShape::ClassApi;
    if !options_api && !is_class {
        return None;
    }

    let (start, end) = super::facts::binding_span(&analysis.croquis, word)?;
    if end <= start {
        return None;
    }

    let offset = analysis.script_source_offset(descriptor, start) as usize;
    let len = analysis.script_source_len(descriptor, start, end) as usize;
    Some(location_from_sfc_offset(ctx, offset, len))
}

pub(crate) fn location_from_sfc_offset(ctx: &IdeContext, offset: usize, len: usize) -> Location {
    let (line, character) = helpers::offset_to_position(&ctx.content, offset);

    Location {
        uri: ctx.uri.clone(),
        range: Range {
            start: Position { line, character },
            end: Position {
                line,
                character: character + len as u32,
            },
        },
    }
}

/// Find definition for a symbol in style context.
pub(crate) fn definition_in_style(ctx: &IdeContext) -> Option<GotoDefinitionResponse> {
    let word = helpers::get_word_at_offset(&ctx.content, ctx.offset)?;

    if word.is_empty() {
        return None;
    }

    // Check for v-bind() references to script variables.
    if is_inside_style_v_bind_argument(&ctx.content, ctx.offset)
        && let Some(descriptor) = ctx.descriptor()
        && let Some(ref script_setup) = descriptor.script_setup
    {
        let content = script_setup.content.as_ref();
        if let Some(binding_loc) = find_binding_location_raw(content, &word) {
            let sfc_offset = script_setup.loc.start + binding_loc.offset;
            let (line, character) = helpers::offset_to_position(&ctx.content, sfc_offset);

            return Some(GotoDefinitionResponse::Scalar(Location {
                uri: ctx.uri.clone(),
                range: Range {
                    start: Position { line, character },
                    end: Position {
                        line,
                        character: character + word.len() as u32,
                    },
                },
            }));
        }
    }

    None
}

fn is_inside_style_v_bind_argument(content: &str, offset: usize) -> bool {
    let mut offset = offset.min(content.len());
    while offset > 0 && !content.is_char_boundary(offset) {
        offset -= 1;
    }

    let Some(v_bind_start) = content.get(..offset).and_then(|head| head.rfind("v-bind(")) else {
        return false;
    };
    let arg_start = v_bind_start + "v-bind(".len();

    !content
        .get(arg_start..offset)
        .is_some_and(|argument| argument.contains(')'))
}

/// Find the location of a binding definition in raw script content (not virtual code).
pub(crate) fn find_binding_location_raw(content: &str, name: &str) -> Option<BindingLocation> {
    let patterns = [
        cstr!("const {name} "),
        cstr!("const {name}="),
        cstr!("const {name}:"),
        cstr!("let {name} "),
        cstr!("let {name}="),
        cstr!("let {name}:"),
        cstr!("var {name} "),
        cstr!("var {name}="),
        cstr!("function {name}("),
        cstr!("function {name} ("),
    ];

    for pattern in &patterns {
        if let Some(pos) = content.find(pattern.as_str()) {
            let name_offset = pattern.find(name).unwrap_or(0);
            let actual_offset = pos + name_offset;

            return Some(BindingLocation {
                name: name.to_string(),
                offset: actual_offset,
                kind: BindingKind::from_pattern(pattern),
            });
        }
    }

    // Check for destructuring patterns
    let destructure_patterns = [
        cstr!("{{ {name} }}"),
        cstr!("{{ {name}, "),
        cstr!("{{ {name} ,"),
        cstr!(", {name} }}"),
        cstr!(", {name}, "),
        cstr!(" {name} }}"),
        cstr!(" {name}, "),
    ];

    for pattern in &destructure_patterns {
        if let Some(pos) = content.find(pattern.as_str()) {
            let name_offset = pattern.find(name).unwrap_or(0);
            let actual_offset = pos + name_offset;

            return Some(BindingLocation {
                name: name.to_string(),
                offset: actual_offset,
                kind: BindingKind::Destructure,
            });
        }
    }

    // Check for import patterns
    let import_patterns = [
        cstr!("import {name} from"),
        cstr!("import {{ {name} }}"),
        cstr!("import {{ {name}, "),
        cstr!("import {{ {name} ,"),
        cstr!(", {name} }}"),
    ];

    for pattern in &import_patterns {
        if let Some(pos) = content.find(pattern.as_str()) {
            let name_offset = pattern.find(name).unwrap_or(0);
            let actual_offset = pos + name_offset;

            return Some(BindingLocation {
                name: name.to_string(),
                offset: actual_offset,
                kind: BindingKind::Import,
            });
        }
    }

    None
}

/// Find the location of a binding definition in virtual script content.
///
/// Only the definition tests exercise the virtual-code variant; the server
/// resolves bindings through [`find_binding_location_raw`].
#[cfg(test)]
pub(crate) fn find_binding_location(
    content: &str,
    name: &str,
    _is_setup: bool,
) -> Option<BindingLocation> {
    let content_start = helpers::skip_virtual_header(content);
    let search_content = content.get(content_start..)?;

    let patterns = [
        cstr!("const {name} "),
        cstr!("const {name}="),
        cstr!("let {name} "),
        cstr!("let {name}="),
        cstr!("var {name} "),
        cstr!("var {name}="),
        cstr!("function {name}("),
        cstr!("function {name} ("),
    ];

    for pattern in &patterns {
        if let Some(pos) = search_content.find(pattern.as_str()) {
            let name_offset = pattern.find(name).unwrap_or(0);
            let actual_offset = content_start + pos + name_offset;

            return Some(BindingLocation {
                name: name.to_string(),
                offset: actual_offset,
                kind: BindingKind::from_pattern(pattern),
            });
        }
    }

    // Check for destructuring patterns
    let destructure_pattern = cstr!("{{ {name}");
    if let Some(pos) = search_content.find(destructure_pattern.as_str()) {
        let name_offset = destructure_pattern.find(name).unwrap_or(0);
        let actual_offset = content_start + pos + name_offset;

        return Some(BindingLocation {
            name: name.to_string(),
            offset: actual_offset,
            kind: BindingKind::Destructure,
        });
    }

    let destructure_patterns = [
        cstr!("{{ {name}, "),
        cstr!("{{ {name} }}"),
        cstr!(", {name} }}"),
        cstr!(", {name}, "),
    ];

    for pattern in &destructure_patterns {
        if let Some(pos) = search_content.find(pattern.as_str()) {
            let name_offset = pattern.find(name).unwrap_or(0);
            let actual_offset = content_start + pos + name_offset;

            return Some(BindingLocation {
                name: name.to_string(),
                offset: actual_offset,
                kind: BindingKind::Destructure,
            });
        }
    }

    None
}
