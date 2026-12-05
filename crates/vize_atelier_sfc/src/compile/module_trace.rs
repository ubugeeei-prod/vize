//! Source-map provenance for `compile_sfc`'s module assembly (Davinci P3-9).
//!
//! Every helper here is inert unless the compile asked for a map: the traced
//! variants of each pass return byte-identical text, so turning maps on never
//! changes the module (TS-11).

use oxc_span::SourceType;
use vize_carton::{String, ToCompactString, profile};

use super::bindings;
use crate::compile_script::artifacts::erase_artifact_macro_statements_traced;
use crate::compile_script::lazy_hydration::{
    LazyHydrationTransform, transform_lazy_hydration_macros_with_runtime,
};
use crate::compile_script::typescript::{transform_script_to_js, transform_script_to_js_traced};
use crate::module_map::{Runs, edit_runs, module_map_value};
use crate::rewrite_default::{rewrite_default_traced, rewrite_default_traced_observed};
use crate::types::{SfcDescriptor, SfcScriptBlock};

use super::output_module::{rewrite_client_render_for_sfc_main, rewrite_client_render_traced};

/// A script block's content after the lazy-hydration and artifact-macro
/// passes, and (when `trace`) that content's provenance in `.vue` offsets.
pub(super) fn prepared_script(
    block: &SfcScriptBlock<'_>,
    trace: bool,
    nuxt_page_meta: bool,
    runtime_module_name: &str,
) -> (Option<LazyHydrationTransform>, String, Option<Runs>) {
    let lazy = transform_lazy_hydration_macros_with_runtime(&block.content, runtime_module_name);
    let source = lazy.as_ref().map_or_else(
        || block.content.to_compact_string(),
        |lazy| lazy.code.clone(),
    );
    let block_runs = || Runs::identity(block.content.len()).offset_origin(block.loc.start);
    let mut runs = trace.then(|| match &lazy {
        Some(lazy) => lazy.runs.compose(&block_runs()),
        None => block_runs(),
    });
    let content = match erase_artifact_macro_statements_traced(&source, nuxt_page_meta) {
        Some((erased, erased_runs)) => {
            runs = runs.map(|runs| erased_runs.compose(&runs));
            erased
        }
        None => source,
    };
    (lazy, content, runs)
}

/// A normal `<script>` block: rewrite its default export only when generated
/// render or component metadata must be attached, or when the authored script
/// has no default export and needs the existing empty-component fallback.
/// Strip TypeScript when the output is JavaScript, carrying `runs` through.
/// `source_type` is the block's grammar, so a `lang="tsx"` or `"jsx"` script
/// is read with its JSX.
pub(super) fn script_module(
    content: &str,
    runs: Option<Runs>,
    source_type: SourceType,
    is_ts: bool,
    requires_generated_component: bool,
) -> (String, Option<Runs>, bool) {
    let (rewritten, has_default_export, rewrite_runs) = profile!(
        "atelier.sfc.normal_script.rewrite_default",
        rewrite_default_traced(content, "_sfc_main", source_type)
    );
    let needs_component_binding = requires_generated_component || !has_default_export;
    let (rewritten, rewrite_runs) = if needs_component_binding {
        (rewritten, rewrite_runs)
    } else {
        (content.to_compact_string(), Runs::identity(content.len()))
    };
    let runs = runs.map(|runs| rewrite_runs.compose(&runs));
    if !source_type.is_typescript() || is_ts {
        return (rewritten, runs, needs_component_binding);
    }
    let (script, runs) = profile!(
        "atelier.sfc.normal_script.ts_to_js",
        match runs {
            Some(runs) => {
                let (js, js_runs) = transform_script_to_js_traced(&rewritten, source_type);
                (js, Some(js_runs.compose(&runs)))
            }
            None => (transform_script_to_js(&rewritten, source_type), None),
        }
    );
    (script, runs, needs_component_binding)
}

/// Normal scripts with templates share their clean original Program with binding analysis.
pub(super) fn script_module_with_options(
    content: &str,
    runs: Option<Runs>,
    source_type: SourceType,
    is_ts: bool,
    requires_generated_component: bool,
    lang: Option<&str>,
    preamble: Option<String>,
) -> (
    String,
    Option<Runs>,
    bool,
    usize,
    bindings::OriginalOptionsBindings,
) {
    let convert_typescript = source_type.is_typescript() && !is_ts;
    let mut preamble = preamble;
    let ((script, runs, needs_component_binding, script_at), observed) = profile!(
        "atelier.sfc.normal_script.rewrite_default",
        rewrite_default_traced_observed(
            content,
            "_sfc_main",
            source_type,
            |rewrite| {
                let (script, runs, needs_component_binding) = {
                    let (rewritten, has_default_export, rewrite_runs) = rewrite;
                    let needs_component_binding =
                        requires_generated_component || !has_default_export;
                    let (rewritten, rewrite_runs) = if needs_component_binding {
                        (rewritten, rewrite_runs)
                    } else {
                        (content.to_compact_string(), Runs::identity(content.len()))
                    };
                    let runs = runs.map(|runs| rewrite_runs.compose(&runs));
                    (rewritten, runs, needs_component_binding)
                };
                let (script, script_at) = if convert_typescript {
                    (script, 0)
                } else {
                    prepend_preamble(script, preamble.take())
                };
                (script, runs, needs_component_binding, script_at)
            },
            |arena, admitted| {
                profile!(
                    "atelier.sfc.normal_script.options_api_bindings",
                    bindings::from_original_program(arena, admitted, content, lang)
                )
            }
        )
    );
    // Unavailable observations retain the caller's original fallback timing,
    // after rewrite/TypeScript/lazy temporaries have been dropped.
    let options_bindings = observed.unwrap_or(bindings::OriginalOptionsBindings::Unavailable);
    if convert_typescript {
        // The observed helper has returned and dropped its original Program
        // arena before the TypeScript transformer allocates its own arena.
        let (script, runs) = profile!(
            "atelier.sfc.normal_script.ts_to_js",
            match runs {
                Some(runs) => {
                    let (js, js_runs) = transform_script_to_js_traced(&script, source_type);
                    (js, Some(js_runs.compose(&runs)))
                }
                None => (transform_script_to_js(&script, source_type), None),
            }
        );
        let (script, script_at) = prepend_preamble(script, preamble);
        return (
            script,
            runs,
            needs_component_binding,
            script_at,
            options_bindings,
        );
    }
    (
        script,
        runs,
        needs_component_binding,
        script_at,
        options_bindings,
    )
}

pub(super) fn prepend_preamble(script: String, preamble: Option<String>) -> (String, usize) {
    match preamble {
        Some(mut preamble) => {
            let script_at = preamble.len();
            preamble.push_str(&script);
            (preamble, script_at)
        }
        None => (script, 0),
    }
}

/// Carry `runs` through v-model demotion, which rewrote `const` to `let` at
/// each of `starts` in a text of `len` bytes.
pub(super) fn demoted(runs: Option<Runs>, len: usize, starts: &[usize]) -> Option<Runs> {
    let edits: Vec<_> = starts
        .iter()
        .map(|&start| (start, start + "const".len(), "let".len()))
        .collect();
    runs.map(|runs| edit_runs(len, &edits).compose(&runs))
}

/// A normal-script component's client render block: the template's render
/// function renamed for `_sfc_main`, and the template map (`None` when the
/// compile records none) carried through the rename.
pub(super) fn client_render(template_code: &str, map: Option<Runs>) -> (String, Option<Runs>) {
    match map {
        Some(map) => {
            let (renamed, rename) = rewrite_client_render_traced(template_code);
            (renamed, Some(rename.compose(&map)))
        }
        None => (rewrite_client_render_for_sfc_main(template_code), None),
    }
}

/// The `SfcCompileResult.map` of `code`, given the provenance of the module
/// before `finalize_output_mode` (`output`, placed at byte `at`) and that
/// pass's own provenance (`rewrite`, `None` when it kept the module).
pub(super) fn module_map(
    code: &str,
    output: Option<Runs>,
    at: usize,
    rewrite: Option<Runs>,
    descriptor: &SfcDescriptor<'_>,
    filename: &str,
) -> Option<serde_json::Value> {
    module_map_with_render(code, output, at, None, rewrite, descriptor, filename)
}

/// [`module_map`] for a module that also holds a render block the script's
/// provenance does not cover: `render` is that block's offset in the module
/// before `finalize_output_mode` and its template provenance.
pub(super) fn module_map_with_render(
    code: &str,
    output: Option<Runs>,
    at: usize,
    render: Option<(usize, Runs)>,
    rewrite: Option<Runs>,
    descriptor: &SfcDescriptor<'_>,
    filename: &str,
) -> Option<serde_json::Value> {
    let mut placed = Runs::default();
    // Some generated SFC shapes trim trailing newlines before building the
    // map. Clip a verbatim script run to the emitted module so validation
    // keeps the remaining authored bytes instead of discarding the whole run.
    let output = output?.slice(0, code.len().saturating_sub(at));
    // SSR and Vapor place the render before the script. Composition searches
    // these runs in generated-text order, even when the final map sorts them.
    match render {
        Some((render_at, render)) if render_at < at => {
            placed.append(render_at, &render);
            placed.append(at, &output);
        }
        render => {
            placed.append(at, &output);
            if let Some((render_at, render)) = render {
                placed.append(render_at, &render);
            }
        }
    }
    let provenance = match rewrite {
        Some(rewrite) => rewrite.compose(&placed),
        None => placed,
    };
    module_map_value(code, provenance, filename, &descriptor.source)
}
