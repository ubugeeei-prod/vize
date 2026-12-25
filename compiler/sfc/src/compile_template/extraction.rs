//! Extraction of imports, hoisted consts, and render functions from compiled template code.

use vize_shared_lib::{String, ToCompactString};

use super::string_tracking::{
    StringTrackState, count_braces_with_state, count_delims_with_state, count_parens_with_state,
};
use super::{TemplateBlockCompileResult, TemplateCodeSections};
use crate::module_map::Runs;

/// Slice the structural sections out of compiled template code using
/// emission-recorded byte offsets.
///
/// Produces the same `(imports, hoisted, preamble, render_body, name)` tuple
/// as [`extract_template_parts`], but without re-scanning the whole module
/// line by line: the codegen pipeline already knows where each section
/// starts and ends, so this is slicing plus a trim pass over the (tiny)
/// asset-resolution region.
pub(crate) fn slice_template_parts(
    template_code: &str,
    sections: &TemplateCodeSections,
) -> (String, String, String, String, &'static str) {
    let slice = |(start, end): (usize, usize)| template_code.get(start..end).unwrap_or_default();

    let imports = String::new(slice(sections.imports));
    let hoisted = String::new(slice(sections.hoisted));

    let assets_raw = slice(sections.assets);
    let mut preamble = String::with_capacity(assets_raw.len());
    for statement in asset_statements(assets_raw) {
        preamble.push_str(statement);
        preamble.push('\n');
    }
    let render_body = String::new(return_expression(slice(sections.return_expr)));

    (imports, hoisted, preamble, render_body, "render")
}

/// Asset-resolution statements carry the render function's indentation; the
/// inline assembly expects them trimmed, one per line. The region also ends
/// with the blank separator line codegen emits before `return`.
fn asset_statements(assets: &str) -> impl Iterator<Item = &str> {
    assets
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
}

/// Same trailing cleanup as `finalize_render_body`: drop trailing whitespace,
/// then at most one `;`.
fn return_expression(return_expr: &str) -> &str {
    let body = return_expr.trim_end_matches([' ', '\t', '\n', '\r']);
    body.strip_suffix(';').unwrap_or(body)
}

/// Where the `preamble` and `render_body` of [`slice_template_parts`] were
/// copied from in `template_code`, for the source map of an inline render.
pub(crate) fn slice_template_parts_runs(
    template_code: &str,
    sections: &TemplateCodeSections,
) -> (Runs, Runs) {
    let slice = |(start, end): (usize, usize)| template_code.get(start..end).unwrap_or_default();
    let mut preamble = Runs::default();
    preamble.copy_lines(
        0,
        template_code,
        asset_statements(slice(sections.assets)),
        0,
    );
    let mut render_body = Runs::default();
    let body = return_expression(slice(sections.return_expr));
    render_body.copy(0, sections.return_expr.0, body.len());
    (preamble, render_body)
}

/// Where `render_fn`, the function [`template_parts_full`] returned for
/// `output`, was copied from in `output.code`, for its source map.
///
/// Both extractions keep the function's lines in order and end each with one
/// `\n`. The runs are verified against the code, so a line the scanner filed
/// under another part loses its mapping instead of shifting the rest.
pub(crate) fn render_fn_runs(output: &TemplateBlockCompileResult, render_fn: &str) -> Runs {
    let function = output.code.get(output.render_at..).unwrap_or_default();
    let lines = function.lines().scan(0, |end, line| {
        let inside = *end < render_fn.len();
        *end += line.len() + 1;
        inside.then_some(line)
    });
    let mut runs = Runs::default();
    runs.copy_lines(0, &output.code, lines, 0);
    runs.verified(render_fn, &output.code)
}

/// Imports, hoists and the whole render function of a compiled template:
/// sliced from its recorded sections when its lane records them (DOM).
pub(crate) fn template_parts_full(
    output: &TemplateBlockCompileResult,
) -> (String, String, String, &'static str) {
    match &output.sections {
        Some(sections) => slice_template_parts_full(&output.code, sections),
        None => extract_template_parts_full(&output.code),
    }
}

/// [`extract_template_parts_full`] over emission-recorded sections: only the
/// preamble is line-scanned, and the render function is its recorded section
/// instead of a brace-counted line range.
pub(crate) fn slice_template_parts_full(
    template_code: &str,
    sections: &TemplateCodeSections,
) -> (String, String, String, &'static str) {
    let (start, end) = sections.function;
    let (imports, hoisted, _, _) =
        extract_template_parts_full(template_code.get(..start).unwrap_or_default());
    let function = template_code.get(start..end).unwrap_or_default();
    let mut render_fn = String::with_capacity(function.len() + 1);
    for line in function.lines() {
        render_fn.push_str(line);
        render_fn.push('\n');
    }
    let render_fn_name = function
        .lines()
        .next()
        .and_then(|line| detect_render_export_name(line.trim()))
        .unwrap_or("");
    (imports, hoisted, render_fn, render_fn_name)
}

fn is_vapor_template_declaration(line: &str) -> bool {
    line.starts_with("const t") && line.contains("_template(")
}

/// A hoisted const declaration may span multiple lines when its value is a multi-line
/// object/array/paren literal, e.g.
///
/// ```text
/// const _hoisted_1 = { style: {
///   position: 'absolute',
/// } }
/// ```
///
/// Returns the net delimiter depth opened by `line` (over all of `{} [] ()`), so the caller
/// can keep appending continuation lines to `hoisted` until the depth returns to zero. Without
/// this the continuation lines were dropped, truncating the declaration into invalid JS.
fn hoisted_line_open_depth(line: &str, state: &mut StringTrackState) -> i32 {
    count_delims_with_state(line, state)
}

fn detect_render_export_name(trimmed: &str) -> Option<&'static str> {
    if trimmed.starts_with("export function render(") || trimmed.starts_with("function render(") {
        Some("render")
    } else if trimmed.starts_with("export function ssrRender(")
        || trimmed.starts_with("function ssrRender(")
    {
        Some("ssrRender")
    } else {
        None
    }
}

fn finalize_render_body(render_body: &mut String) {
    while render_body.ends_with([' ', '\t', '\n', '\r']) {
        render_body.pop();
    }

    if render_body.ends_with(';') {
        render_body.pop();
    }
}

/// Extract imports, hoisted consts, and render function from compiled template code.
///
/// This is a line scanner over the compiler output rather than a second JS parse
/// or regex pipeline. `StringTrackState` carries string/comment/template-literal
/// state across lines so brace depth stays correct while still keeping the
/// profiled build path allocation-light.
///
/// Returns (imports, hoisted, render_function, render_function_name) where
/// render_function is the full function definition.
pub(crate) fn extract_template_parts_full(
    template_code: &str,
) -> (String, String, String, &'static str) {
    let mut imports = String::default();
    let mut hoisted = String::default();
    let mut render_fn = String::default();
    let mut render_fn_name = "";
    let mut in_render = false;
    let mut brace_depth = 0;
    let mut brace_state = StringTrackState::default();
    // Depth/state for a hoisted declaration whose value spans multiple lines.
    let mut hoisted_depth = 0;
    let mut hoisted_state = StringTrackState::default();

    for line in template_code.lines() {
        let trimmed = line.trim();

        // Continuation lines of a multi-line hoisted declaration: keep collecting until the
        // value's delimiters are balanced so the declaration is emitted intact.
        if hoisted_depth > 0 {
            hoisted_depth += hoisted_line_open_depth(line, &mut hoisted_state);
            hoisted.push_str(line);
            hoisted.push('\n');
            continue;
        }

        if trimmed.starts_with("import ") {
            imports.push_str(line);
            imports.push('\n');
        } else if let Some(name) = detect_render_export_name(trimmed) {
            in_render = true;
            render_fn_name = name;
            brace_depth = 0;
            brace_state = StringTrackState::default();
            brace_depth += count_braces_with_state(line, &mut brace_state);
            render_fn.push_str(line);
            render_fn.push('\n');
        } else if trimmed.starts_with("const _hoisted_")
            || is_vapor_template_declaration(trimmed)
            || (!trimmed.is_empty() && !in_render)
        {
            hoisted_state = StringTrackState::default();
            hoisted_depth = hoisted_line_open_depth(line, &mut hoisted_state);
            hoisted.push_str(line);
            hoisted.push('\n');
        } else if in_render {
            brace_depth += count_braces_with_state(line, &mut brace_state);
            render_fn.push_str(line);
            render_fn.push('\n');

            if brace_depth == 0 {
                in_render = false;
            }
        }
    }

    (imports, hoisted, render_fn, render_fn_name)
}

/// Extract imports, hoisted consts, preamble (component/directive resolution), and render body
/// from compiled template code.
/// Returns (imports, hoisted, preamble, render_body, render_function_name)
pub(crate) fn extract_template_parts(
    template_code: &str,
) -> (String, String, String, String, &'static str) {
    let mut imports = String::default();
    let mut hoisted = String::default();
    let mut preamble = String::default(); // Component/directive resolution statements
    let mut render_body = String::default();
    let mut render_fn_name = "";
    let mut in_render = false;
    let mut in_block_render = false;
    let mut in_return = false;
    let mut brace_depth = 0;
    let mut brace_state = StringTrackState::default();
    let mut paren_state = StringTrackState::default();
    let mut return_paren_depth = 0;
    let mut pending_ternary_continuation = false;
    // Depth/state for a hoisted declaration whose value spans multiple lines.
    let mut hoisted_depth = 0;
    let mut hoisted_state = StringTrackState::default();

    for line in template_code.lines() {
        let trimmed = line.trim();

        // Continuation lines of a multi-line hoisted declaration: keep collecting until the
        // value's delimiters are balanced so the declaration is emitted intact. Previously
        // these lines fell through and were dropped, truncating the const into invalid JS.
        if hoisted_depth > 0 {
            hoisted_depth += hoisted_line_open_depth(line, &mut hoisted_state);
            hoisted.push_str(line);
            hoisted.push('\n');
            continue;
        }

        if trimmed.starts_with("import ") {
            imports.push_str(line);
            imports.push('\n');
        } else if trimmed.starts_with("const _hoisted_") || is_vapor_template_declaration(trimmed) {
            // Hoisted template variables (value may span multiple lines).
            hoisted_state = StringTrackState::default();
            hoisted_depth = hoisted_line_open_depth(line, &mut hoisted_state);
            hoisted.push_str(line);
            hoisted.push('\n');
        } else if let Some(name) = detect_render_export_name(trimmed) {
            in_render = true;
            render_fn_name = name;
            in_block_render = trimmed.starts_with("function render(") && trimmed.contains("$props");
            brace_depth = 0;
            brace_state = StringTrackState::default();
            paren_state = StringTrackState::default();
            brace_depth += count_braces_with_state(line, &mut brace_state);
        } else if in_render {
            let brace_delta = count_braces_with_state(line, &mut brace_state);
            let next_brace_depth = brace_depth + brace_delta;

            if in_block_render {
                if !(next_brace_depth == 0 && trimmed == "}") {
                    if !render_body.is_empty() {
                        render_body.push('\n');
                    }
                    render_body.push_str(line);
                }

                brace_depth = next_brace_depth;
                if brace_depth == 0 {
                    in_render = false;
                    in_block_render = false;
                }
                continue;
            }

            brace_depth = next_brace_depth;

            if pending_ternary_continuation && !trimmed.is_empty() {
                if trimmed.starts_with('?') || trimmed.starts_with(':') {
                    pending_ternary_continuation = false;
                } else {
                    pending_ternary_continuation = false;
                    in_return = false;
                    finalize_render_body(&mut render_body);
                }
            }

            // Extract the return statement inside the render function (may span multiple lines)
            if in_return {
                // Continue collecting return body
                render_body.push('\n');
                render_body.push_str(line);
                return_paren_depth += count_parens_with_state(line, &mut paren_state);

                if return_paren_depth <= 0 {
                    pending_ternary_continuation = true;
                }
            } else if let Some(stripped) = trimmed.strip_prefix("return ") {
                render_body = stripped.to_compact_string();
                // Count parentheses to handle multi-line return (string-aware)
                paren_state = StringTrackState::default();
                return_paren_depth = count_parens_with_state(stripped, &mut paren_state);
                if return_paren_depth > 0 {
                    in_return = true;
                } else {
                    in_return = true;
                    pending_ternary_continuation = true;
                }
            } else if trimmed.starts_with("const _component_")
                || trimmed.starts_with("const _directive_")
            {
                // Component/directive resolution statements go in preamble
                preamble.push_str(trimmed);
                preamble.push('\n');
            }

            if brace_depth == 0 {
                in_render = false;
            }
        }
    }

    if in_return {
        finalize_render_body(&mut render_body);
    }

    (imports, hoisted, preamble, render_body, render_fn_name)
}
