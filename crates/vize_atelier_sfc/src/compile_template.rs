//! Template compilation for Vue SFCs.
//!
//! This module handles compilation of `<template>` blocks,
//! supporting both DOM mode and Vapor mode.

use vize_l0::dump::capture::StageCapture;
use vize_l0::{String, ToCompactString, profile};
mod duplicates;
mod error_list;
mod extraction;
mod plugin_outputs;
mod render_map;
mod ssr_direct;
mod string_tracking;
mod vapor;

#[cfg(test)]
mod section_offsets_tests;
#[cfg(test)]
mod tests;

pub use error_list::{TEMPLATE_ERRORS_PREFIX, template_error_details};
pub(crate) use extraction::{
    extract_template_parts, render_fn_runs, slice_template_parts, slice_template_parts_runs,
    template_parts_full,
};
pub(crate) use vapor::compile_template_block_vapor;

use vize_atelier_core::TemplateSyntaxMode;
use vize_atelier_core::{CodegenExperimentalOptions, CodegenOptions};
use vize_l0::Allocator;

use vize_atelier_core::CompilerErrorWithSource;
use vize_l1_to_l2::lower::pug::PugSourceMap;

use crate::module_map::Runs;
use crate::types::{
    BindingMetadata, BlockLocation, SfcError, SfcTemplateBlock, TemplateCompileOptions,
};
use vize_atelier_core::options::CustomElementMatcher;
use vize_l4::module::OutputModule;

pub(crate) struct TemplateBlockCompileResult {
    pub(crate) code: String,
    /// Bytes of `code` mapped to the authored SFC bytes they were generated
    /// from, when the compile asked for a source map and the lane records one.
    pub(crate) map: Option<Runs>,
    pub(crate) warnings: std::vec::Vec<SfcError>,
    /// Section boundaries of `code`, recorded while the render module was
    /// emitted. `None` for the SSR/Vapor lanes (they re-scan via
    /// `extract_template_parts_full`) and for codegen error paths.
    pub(crate) sections: Option<TemplateCodeSections>,
    /// Where the render function starts in `code`, for placing `map`.
    pub(crate) render_at: usize,
}

/// Byte ranges into [`TemplateBlockCompileResult::code`] marking the sections
/// the SFC assembly consumes. Mirrors what [`extraction::extract_template_parts`]
/// and [`extraction::extract_template_parts_full`] reconstruct by line
/// scanning, but recorded at emission so the hot path can slice instead.
#[derive(Debug, Clone, Copy)]
pub(crate) struct TemplateCodeSections {
    /// `import { ... } from "vue"` line(s), trailing newline included.
    pub(crate) imports: (usize, usize),
    /// Hoisted module-level declarations, one per line.
    pub(crate) hoisted: (usize, usize),
    /// The whole render function.
    pub(crate) function: (usize, usize),
    /// Component/directive resolution statements inside the render function
    /// (raw slice; lines carry codegen indentation).
    pub(crate) assets: (usize, usize),
    /// The root `return` expression of the render function.
    pub(crate) return_expr: (usize, usize),
}

pub(crate) struct TemplateBlockCompileContext<'a> {
    pub(crate) scope_id: &'a str,
    pub(crate) apply_scope_id: bool,
    /// Whether the component has any `<style scoped>` block. When true, hoisted
    /// module-level static vnodes must carry the `data-v-*` attribute so scoped
    /// CSS selectors continue to match them in client builds.
    pub(crate) has_scoped: bool,
    /// Whether this SFC owns a scoped :slotted() style.
    pub(crate) slotted: bool,
    pub(crate) is_ts: bool,
    pub(crate) inline: bool,
    pub(crate) component_name: Option<&'a str>,
    pub(crate) experimental_self_component: bool,
    pub(crate) bindings: Option<&'a BindingMetadata>,
    pub(crate) script_tables: Option<vize_atelier_core::lane::ScriptTables>,
    /// Whether the caller composes the backend template map into its result
    /// without one being asked for: the authored Pug a template-only
    /// assembly maps back to. Otherwise a template map is composed only when
    /// [`vize_atelier_dom::DomCompilerOptions::source_map`] asks for one.
    pub(crate) collect_map: bool,
    /// The complete authored SFC, used only when a template diagnostic needs
    /// an exact host-file location.
    pub(crate) authored_source: Option<&'a str>,
    /// Derived-HTML offsets to authored-Pug offsets for `lang="pug|jade"`.
    pub(crate) pug_source_map: Option<&'a PugSourceMap>,
}

/// Compile template block
#[cfg(test)]
pub(crate) fn compile_template_block(
    allocator: &Allocator,
    template: &SfcTemplateBlock,
    options: &TemplateCompileOptions,
    custom_elements: &CustomElementMatcher,
    ctx: TemplateBlockCompileContext<'_>,
    template_syntax: TemplateSyntaxMode,
    codegen_options: &CodegenOptions,
) -> Result<TemplateBlockCompileResult, SfcError> {
    compile_template_block_with_capture(
        allocator,
        template,
        options,
        custom_elements,
        ctx,
        template_syntax,
        codegen_options,
        None,
    )
}

/// Compile a template and observe the backend that supplies its render code.
#[expect(clippy::too_many_arguments, reason = "independent compile inputs")]
pub(crate) fn compile_template_block_with_capture(
    allocator: &Allocator,
    template: &SfcTemplateBlock,
    options: &TemplateCompileOptions,
    custom_elements: &CustomElementMatcher,
    ctx: TemplateBlockCompileContext<'_>,
    template_syntax: TemplateSyntaxMode,
    codegen_options: &CodegenOptions,
    mut capture: Option<&mut StageCapture>,
) -> Result<TemplateBlockCompileResult, SfcError> {
    plugin_outputs::refuse_unsupported(
        options,
        template,
        if options.ssr { "ssr" } else { "vdom" },
    )?;
    let eager_preflight = options.ssr;
    #[cfg(all(test, feature = "legacy-dom-differential"))]
    let eager_preflight = eager_preflight || duplicates::original_preflight_requested();
    if eager_preflight && !options.dialect.is_legacy() {
        duplicates::reject_duplicate_props(template)?;
    }
    let TemplateBlockCompileContext {
        scope_id,
        apply_scope_id,
        has_scoped,
        slotted,
        is_ts,
        inline,
        component_name,
        experimental_self_component,
        bindings,
        script_tables,
        collect_map,
        authored_source,
        pug_source_map,
    } = ctx;
    // A template map is opt-in: composing it into a component's map costs
    // the compile a second template lane until the native emitter records
    // its own links.
    let compose_map = codegen_options.source_map
        && options
            .compiler_options
            .as_ref()
            .is_some_and(|compiler| compiler.source_map);
    let collect_map = collect_map || compose_map;
    let compiler_options = options.compiler_options.as_ref();
    let scope_attr = if apply_scope_id {
        let mut attr = String::with_capacity(scope_id.len() + 7);
        attr.push_str("data-v-");
        attr.push_str(scope_id);
        Some(attr)
    } else {
        None
    };

    if options.ssr {
        let ssr_opts = vize_atelier_ssr::SsrCompilerOptions {
            scope_id: scope_attr,
            comments: compiler_options.is_some_and(|opts| opts.comments),
            experimental_in_tag_comments: compiler_options
                .is_some_and(|opts| opts.experimental_in_tag_comments),
            experimental_patterned_template: compiler_options
                .is_some_and(|opts| opts.experimental_patterned_template),
            component_name: component_name.map(|name| name.to_compact_string()),
            inline: false,
            is_ts,
            custom_renderer: options.custom_renderer,
            vapor: options.vapor,
            ssr_css_vars: options.ssr_css_vars.clone(),
            dialect: options.dialect,
            binding_metadata: bindings.cloned(),
            script_tables,
            directive_contracts: compiler_options
                .map(|opts| opts.directive_contracts.clone())
                .unwrap_or_default(),
        };
        let ssr_experimental_options = vize_atelier_ssr::SsrCompilerExperimentalOptions {
            component_name: component_name.map(|name| name.to_compact_string()),
            self_component: experimental_self_component,
            source_map: compose_map,
            ..vize_atelier_ssr::SsrCompilerExperimentalOptions::default()
        };
        // SFC callers own the build target (Vite forwards isProduction here).
        // Unlike JavaScript compiler bundles, native code has no NODE_ENV
        // module-load side effect; mismatched JS build/isProd combinations
        // are not inferred from the process environment.
        let ssr_context =
            vize_atelier_ssr::SsrSfcContext::new(slotted).with_development(!options.is_prod);

        // A requested map is composed into the component's, which needs links
        // a template's own map does not carry.
        let composing = compose_map
            .then(|| vize_atelier_core::codegen::document::Composing::begin(&template.content));
        let (errors, result) = profile!(
            "atelier.sfc.template.ssr",
            if let Some(capture) = capture {
                ssr_direct::compile_captured(
                    allocator,
                    &template.content,
                    ssr_opts,
                    template_syntax,
                    custom_elements.clone(),
                    ssr_experimental_options,
                    ssr_context,
                    codegen_options,
                    capture,
                )
            } else {
                ssr_direct::compile(
                    allocator,
                    &template.content,
                    ssr_opts,
                    template_syntax,
                    custom_elements.clone(),
                    ssr_experimental_options,
                    ssr_context,
                    codegen_options,
                )
            }
        );

        // Recoverable parser diagnostics (e.g. duplicate attribute) must
        // not gate SFC compilation, or a single `<div id=a id=b>` produces
        // a 0-byte module marked as success. (#958)
        let fatal: Vec<_> = errors
            .iter()
            .filter(|e| !e.is_recoverable())
            .map(|e| CompilerErrorWithSource::new(e, &template.content))
            .collect();
        if !fatal.is_empty() {
            let mut message = String::from(TEMPLATE_ERRORS_PREFIX);
            use std::fmt::Write as _;
            let _ = write!(&mut message, "{:?}", fatal);
            return Err(SfcError {
                message,
                code: Some("TEMPLATE_ERROR".to_compact_string()),
                loc: Some(fatal_location(
                    &errors,
                    template,
                    authored_source,
                    pug_source_map,
                )),
            });
        }

        let points = composing.and_then(|composing| composing.take_points());
        let output = OutputModule::from_render_chunks(result.preamble, result.code);
        let map = render_map::render_map(
            result.map.as_deref(),
            points.as_deref(),
            &output,
            template,
            pug_source_map,
        );
        return Ok(TemplateBlockCompileResult {
            render_at: output.function_base_offset(),
            code: output.into_code(),
            map,
            warnings: recoverable_template_warnings(&errors),
            sections: None,
        });
    }

    // Build DOM compiler options
    let mut dom_opts = options.compiler_options.clone().unwrap_or_default();
    dom_opts.mode = vize_atelier_core::options::CodegenMode::Module;
    dom_opts.prefix_identifiers = true;
    // Template-only assembly composes these anchors into the complete SFC map,
    // and so does any assembly whose template map was asked for. A template
    // map asked for without a module map is not built.
    if collect_map || dom_opts.source_map {
        dom_opts.source_map = collect_map && codegen_options.source_map;
    }
    // Vue applies SFC scope IDs at runtime. Only module-level hoisted VNodes
    // need an explicit scope attr baked into their props.
    dom_opts.scope_id = None;
    // Hoisted module-level static vnodes are created at import time, when the
    // runtime's `currentScopeId` is null, so the runtime cannot stamp the
    // scoped-CSS attribute on them. Bake `data-v-*` directly into their props
    // here whenever the component owns a scoped style block.
    let hoisted_scope_attr = if has_scoped {
        let mut attr = String::with_capacity(scope_id.len() + 7);
        attr.push_str("data-v-");
        attr.push_str(scope_id);
        Some(attr)
    } else {
        None
    };
    dom_opts.ssr = options.ssr;
    dom_opts.is_ts = is_ts;
    dom_opts.custom_renderer = options.custom_renderer;
    dom_opts.dialect = options.dialect;
    let codegen_experimental_options = CodegenExperimentalOptions {
        component_name: component_name.map(|name| name.to_compact_string()),
        self_component: experimental_self_component,
    };

    // For script setup, use inline mode to match Vue's actual compiler behavior
    // Inline mode generates direct closure references (e.g., msg instead of $setup.msg)
    // which are captured in the setup() function scope
    if inline && bindings.is_some() {
        dom_opts.inline = true;
        dom_opts.cache_handlers = true;
    }

    // Pass binding metadata directly (no string conversion needed)
    dom_opts.binding_metadata = bindings.cloned();

    // Reactive sources and component registrations beyond the metadata.
    dom_opts.script_tables = script_tables;

    // SFC assembly consumes diagnostics and emitted render code. The
    // section-only entry selects L2 where it can preserve the full module,
    // and falls back to the compatibility path for unsupported shapes.
    let mut preflight = duplicates::Preflight::new(
        template,
        !options.dialect.is_legacy(),
        compiler_options.is_some_and(|options| options.experimental_in_tag_comments),
    );
    let preflight_hook =
        Some(&mut preflight as &mut dyn vize_l4::targets::dom::artifact::SurfacePreflight);
    #[cfg(all(test, feature = "legacy-dom-differential"))]
    let preflight_hook = if duplicates::original_preflight_requested() {
        None
    } else {
        preflight_hook
    };
    // The native hook runs before any captured page/remark, and a false
    // result stops before the legacy entry. Only appended option metadata
    // needs rollback to preserve the eager preflight's exact error boundary.
    let before_preflight = capture.as_deref().map(|capture| capture.options.len());
    // A requested map is composed into the component's, which needs links a
    // template's own map does not carry.
    let composing = compose_map
        .then(|| vize_atelier_core::codegen::document::Composing::begin(&template.content));
    let (errors, result) = profile!(
        "atelier.sfc.template.dom",
        vize_atelier_dom::compile_sfc_template_with_preflight_and_environment(
            allocator,
            &template.content,
            dom_opts,
            template_syntax,
            hoisted_scope_attr,
            custom_elements.clone(),
            codegen_options.clone(),
            codegen_experimental_options,
            has_scoped && !slotted,
            preflight_hook,
            capture.as_deref_mut(),
            !options.is_prod,
        )
    );
    let points = composing.and_then(|composing| composing.take_points());
    let finish_preflight = true;
    #[cfg(all(test, feature = "legacy-dom-differential"))]
    let finish_preflight = finish_preflight && !duplicates::original_preflight_requested();
    if finish_preflight && let Err(error) = preflight.finish() {
        if let (Some(capture), Some(before)) = (capture, before_preflight) {
            capture.options.truncate(before);
        }
        return Err(error);
    }

    // See above — drop recoverable parser diagnostics from the gating
    // check so duplicate-attribute SFCs still produce valid render code. (#958)
    let fatal: Vec<_> = errors
        .iter()
        .filter(|e| !e.is_recoverable())
        .map(|e| CompilerErrorWithSource::new(e, &template.content))
        .collect();
    if !fatal.is_empty() {
        let mut message = String::from(TEMPLATE_ERRORS_PREFIX);
        use std::fmt::Write as _;
        let _ = write!(&mut message, "{:?}", fatal);
        return Err(SfcError {
            message,
            code: Some("TEMPLATE_ERROR".to_compact_string()),
            loc: Some(fatal_location(
                &errors,
                template,
                authored_source,
                pug_source_map,
            )),
        });
    }

    let template_map = result.result.map;

    // Translate the emission-recorded section offsets into the concatenated
    // output: `output = preamble + '\n' + code + '\n'`, where `preamble` is
    // the import statement followed (when hoists exist) by '\n' + hoists.
    let output_module =
        OutputModule::from_render_chunks(result.result.preamble, result.result.code);
    let preamble_len = output_module.imports.len();
    let fn_base = output_module.function_base_offset();
    let fn_end = fn_base + output_module.functions.len();
    let map = render_map::render_map(
        template_map.as_deref(),
        points.as_deref(),
        &output_module,
        template,
        pug_source_map,
    );
    let sections = result.sections.map(|s| TemplateCodeSections {
        imports: (0, s.imports_len),
        hoisted: if preamble_len > s.imports_len {
            (s.imports_len + 1, preamble_len)
        } else {
            (preamble_len, preamble_len)
        },
        function: (fn_base, fn_end),
        assets: (fn_base + s.assets_start, fn_base + s.assets_end),
        return_expr: (fn_base + s.return_expr_start, fn_base + s.return_expr_end),
    });
    let output = output_module.into_code();

    Ok(TemplateBlockCompileResult {
        code: output,
        map,
        warnings: recoverable_template_warnings(&errors),
        sections,
        render_at: fn_base,
    })
}

fn fatal_location(
    errors: &[vize_atelier_core::CompilerError],
    template: &SfcTemplateBlock<'_>,
    authored_source: Option<&str>,
    pug_source_map: Option<&PugSourceMap>,
) -> BlockLocation {
    let Some(pug_source_map) = pug_source_map else {
        return template.loc.clone();
    };
    let Some(source) = authored_source else {
        return template.loc.clone();
    };
    let Some(span) = errors
        .iter()
        .find(|error| !error.is_recoverable())
        .and_then(|error| error.loc.as_ref())
        .map(|location| location.span)
    else {
        return template.loc.clone();
    };
    let span = pug_source_map.to_pug(span);
    block_location(
        source,
        template.loc.start + span.start as usize,
        template.loc.start + span.end as usize,
    )
}

fn block_location(source: &str, start: usize, end: usize) -> BlockLocation {
    fn line_column(source: &str, offset: usize) -> (usize, usize) {
        let target = offset.min(source.len());
        let mut line = 1;
        let mut column = 1;
        for (index, ch) in source.char_indices() {
            if index >= target {
                break;
            }
            if ch == '\n' {
                line += 1;
                column = 1;
            } else {
                column += ch.len_utf8();
            }
        }
        (line, column)
    }

    let start = start.min(source.len());
    let end = end.clamp(start, source.len());
    let (start_line, start_column) = line_column(source, start);
    let (end_line, end_column) = line_column(source, end);
    BlockLocation {
        start,
        end,
        tag_start: start,
        tag_end: end,
        start_line,
        start_column,
        end_line,
        end_column,
    }
}

pub(crate) fn recoverable_template_warnings(
    errors: &[vize_atelier_core::CompilerError],
) -> std::vec::Vec<SfcError> {
    errors
        .iter()
        .filter(|error| {
            error.is_recoverable()
                && error.message
                    != "Invalid self-closing syntax on non-void HTML element was rewritten as an empty element with an explicit end tag."
        })
        .cloned()
        .map(Into::into)
        .collect()
}
