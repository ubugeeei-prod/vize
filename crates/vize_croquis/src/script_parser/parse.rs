//! Public parse entry points for script setup and plain (Options API) scripts.

use oxc_allocator::Allocator;
use oxc_ast::ast::Program;
use oxc_span::SourceType;

use super::module_exports::ModuleExportCapture;
pub(crate) use super::module_exports::parse_script_setup_for_unused;
use super::process;
use super::recovery::parse_program_for_analysis;
use super::result::ScriptParseResult;
use crate::croquis::BindingMetadata;
use crate::scope::ScriptSetupScopeData;
use crate::scope::setup_global_scopes;
use vize_carton::{CompactString, profile};

/// Parse script setup source code using OXC parser with an optional generic parameter.
///
/// `generic` is the value from `<script setup generic="T">` attribute, if present.
///
/// This is a high-performance alternative to string-based analysis,
/// providing accurate AST-based detection with proper span tracking.
pub fn parse_script_setup_with_generic(source: &str, generic: Option<&str>) -> ScriptParseResult {
    parse_script_setup_with_generic_and_jsx(source, generic, false)
}

/// Parse script setup source code using OXC parser with optional JSX syntax.
pub fn parse_script_setup_with_generic_and_jsx(
    source: &str,
    generic: Option<&str>,
    jsx: bool,
) -> ScriptParseResult {
    parse_script_setup_for_unused::<false>(source, generic, jsx, false, false, false)
}

pub(crate) fn parse_script_setup_with_exports<const BUILTIN_TYPES: bool>(
    source: &str,
    generic: Option<&str>,
    jsx: bool,
    unused: bool,
    skip_diagnostics: bool,
    occurrences: bool,
    exports: Option<&mut ModuleExportCapture>,
) -> ScriptParseResult {
    parse_script_setup_with_exports_capture::<BUILTIN_TYPES>(
        source,
        generic,
        jsx,
        unused,
        skip_diagnostics,
        occurrences,
        exports,
        false,
    )
}

#[expect(
    clippy::too_many_arguments,
    reason = "internal demand carrier keeps the public parse surface unchanged"
)]
fn parse_script_setup_with_exports_capture<const BUILTIN_TYPES: bool>(
    source: &str,
    generic: Option<&str>,
    jsx: bool,
    unused: bool,
    skip_diagnostics: bool,
    occurrences: bool,
    exports: Option<&mut ModuleExportCapture>,
    force_value_origins: bool,
) -> ScriptParseResult {
    with_parsed_script_setup(source, jsx, |parsed| {
        analyze_repaired_script_setup::<BUILTIN_TYPES>(
            parsed,
            source,
            generic,
            unused,
            skip_diagnostics,
            occurrences,
            exports,
            force_value_origins,
            false,
        )
    })
}

/// Parse and repair a script setup block once, in the dialect its analysis reads.
pub(crate) fn with_parsed_script_setup<R>(
    source: &str,
    jsx: bool,
    analyze: impl FnOnce(&oxc_parser::ParserReturn<'_>) -> R,
) -> R {
    vize_carton::micro_count!("croquis.setup.parse_requests.bytes", source.len());
    let allocator = Allocator::default();
    let path = if jsx { "script.tsx" } else { "script.ts" };
    let source_type = SourceType::from_path(path).unwrap_or_default();
    let parsed = profile!(
        "croquis.script_setup.oxc_parse",
        parse_program_for_analysis(&allocator, source, source_type)
    );
    analyze(&parsed)
}

#[expect(
    clippy::too_many_arguments,
    reason = "internal demand carrier keeps the public parse surface unchanged"
)]
pub(crate) fn analyze_repaired_script_setup<const BUILTIN_TYPES: bool>(
    ret: &oxc_parser::ParserReturn<'_>,
    source: &str,
    generic: Option<&str>,
    unused: bool,
    skip_diagnostics: bool,
    occurrences: bool,
    mut exports: Option<&mut ModuleExportCapture>,
    force_value_origins: bool,
    initializers: bool,
) -> ScriptParseResult {
    ModuleExportCapture::observe_if(exports.as_deref_mut(), ret);
    if ret.panicked {
        return ScriptParseResult {
            source_program_count: 1,
            ..Default::default()
        };
    }

    let mut result = analyze_script_setup_program_demand_capture::<BUILTIN_TYPES>(
        &ret.program,
        source,
        generic,
        skip_diagnostics,
        occurrences,
        exports,
        !ret.panicked && ret.diagnostics.is_empty(),
        force_value_origins,
        initializers,
    );
    if ret.diagnostics.is_empty()
        && let Some(origins) = result.value_binding_origins.as_mut()
    {
        origins.admit();
    }
    if !ret.diagnostics.is_empty() {
        if let Some(origins) = result.value_binding_origins.as_mut() {
            origins.refuse();
        }
        result.setup_context.clear_ssr_facts();
        result.occurrence_capture = None;
        result.binding_initializers = None;
        if BUILTIN_TYPES {
            result.types.clear_builtin_reactive_types();
        }
    }
    if unused && ret.diagnostics.is_empty() {
        result.unused_bindings = super::unused_setup_bindings(&ret.program, &result, generic);
    }
    result
}

#[cfg(test)]
pub(crate) fn parse_script_setup_for_value_origins<const BUILTIN_TYPES: bool>(
    source: &str,
    generic: Option<&str>,
    jsx: bool,
    unused: bool,
    skip_diagnostics: bool,
    occurrences: bool,
    exports: Option<&mut ModuleExportCapture>,
) -> ScriptParseResult {
    parse_script_setup_with_exports_capture::<BUILTIN_TYPES>(
        source,
        generic,
        jsx,
        unused,
        skip_diagnostics,
        occurrences,
        exports,
        true,
    )
}

/// Analyze an already-parsed script setup program.
///
/// This is the parse-free core of [`parse_script_setup_with_generic`]: callers
/// that already hold an oxc `Program` for the same source (e.g. the SFC
/// compiler's parse-once pipeline) can run the binding/scope analysis without
/// paying for another parse. `source` must be the exact text the program was
/// parsed from.
pub fn analyze_script_setup_program(
    program: &Program<'_>,
    source: &str,
    generic: Option<&str>,
) -> ScriptParseResult {
    analyze_script_setup_program_skipping::<false>(program, source, generic, false)
}

pub(crate) fn analyze_script_setup_program_skipping<const BUILTIN_TYPES: bool>(
    program: &Program<'_>,
    source: &str,
    generic: Option<&str>,
    skip_diagnostics: bool,
) -> ScriptParseResult {
    analyze_script_setup_program_demand::<BUILTIN_TYPES>(
        program,
        source,
        generic,
        skip_diagnostics,
        false,
        None,
        false,
        false,
    )
}

#[expect(
    clippy::too_many_arguments,
    reason = "internal demand carrier follows the source-based setup entrypoint"
)]
pub(crate) fn analyze_script_setup_program_demand<const BUILTIN_TYPES: bool>(
    program: &Program<'_>,
    source: &str,
    generic: Option<&str>,
    skip_diagnostics: bool,
    occurrences: bool,
    exports: Option<&mut ModuleExportCapture>,
    render_admitted: bool,
    initializers: bool,
) -> ScriptParseResult {
    analyze_script_setup_program_demand_capture::<BUILTIN_TYPES>(
        program,
        source,
        generic,
        skip_diagnostics,
        occurrences,
        exports,
        render_admitted,
        false,
        initializers,
    )
}

#[expect(
    clippy::too_many_arguments,
    reason = "internal demand carrier keeps the production analysis surface unchanged"
)]
fn analyze_script_setup_program_demand_capture<const BUILTIN_TYPES: bool>(
    program: &Program<'_>,
    source: &str,
    generic: Option<&str>,
    skip_diagnostics: bool,
    occurrences: bool,
    mut exports: Option<&mut ModuleExportCapture>,
    render_admitted: bool,
    force_value_origins: bool,
    initializers: bool,
) -> ScriptParseResult {
    vize_carton::micro_count!("croquis.setup.analysis_requests.bytes", source.len());
    let source_len = source.len() as u32;

    let mut result = ScriptParseResult {
        source_program_count: 1,
        binding_initializers: initializers.then(Default::default),
        occurrence_capture: occurrences.then(Default::default),
        bindings: BindingMetadata::script_setup(),
        // The builtin-specialized variable fast path does not run the common
        // statement fold, so it cannot establish this closed render proof.
        nuxt_static_render_script: Some(render_admitted && !BUILTIN_TYPES),
        skip_diagnostics,
        ..Default::default()
    };
    result.scopes.reserve_scopes(16);

    // Setup global scope hierarchy (universal → mod)
    profile!(
        "croquis.script_setup.global_scopes",
        setup_global_scopes(&mut result.scopes, source_len)
    );

    let (is_async, callbacks) = super::execution_facts::execution_facts(
        program,
        !skip_diagnostics && source.contains(".map") && source.contains("vue"),
    );
    result.reexecuted_callbacks = callbacks;

    // Enter script setup scope (parent: ~mod)
    result.scopes.enter_script_setup_scope(
        ScriptSetupScopeData {
            is_ts: true,
            is_async,
            generic: generic.map(CompactString::new),
        },
        0,
        source_len,
    );

    if !skip_diagnostics {
        super::extract::prepare_race_analysis(&mut result, program);
        if force_value_origins
            || super::async_components::has_top_level_component_call(program)
            || (generic.is_some()
                && super::value_binding_origins::ValueBindingOrigins::has_homogeneous_object_candidate(program))
        {
            result.value_binding_origins = Some(Box::new(
                super::value_binding_origins::ValueBindingOrigins::new(
                    result.scopes.current_id(),
                    true,
                ),
            ));
        }
    }

    // Process all statements
    profile!("croquis.script_setup.walk_statements", {
        let mut visit = |result: &mut ScriptParseResult, stmt| {
            ModuleExportCapture::observe_statement_if(exports.as_deref_mut(), stmt, true);
            if BUILTIN_TYPES {
                process::process_statement_with_builtin(result, stmt, source);
            } else {
                process::process_statement(result, stmt, source);
            }
        };
        // Select the demand profile once. Both profiles use the existing
        // statement fold; the ordinary declaration path has no new guard.
        if initializers {
            for stmt in &program.body {
                result.note_statement_initializers(stmt);
                visit(&mut result, stmt);
            }
        } else {
            for stmt in &program.body {
                visit(&mut result, stmt);
            }
        }
    });
    if result.bindings.contains("definePageMeta") {
        // A lexical binding owns the call instead of Nuxt's compile-time macro.
        result.nuxt_page_layout = None;
    }

    if let Some(origins) = result.value_binding_origins.as_mut() {
        if !result.invalid_exports.is_empty() {
            origins.refuse();
        }
        origins.finish(&result.scopes);
    }

    // After every binding is known, demote any `type` / `interface` that
    // references a setup-scope value via `typeof` so the virtual TS keeps
    // it inside `__setup` instead of hoisting it to module scope.
    profile!(
        "croquis.script_setup.resolve_type_hoisting",
        result.resolve_type_export_hoisting()
    );
    result.forget_setup_value_prop_types();

    super::expose::extract_exposes(&mut result, program, source);
    result.macros.invalidate_default_objects();
    result
}

/// Parse script setup source code using OXC parser.
///
/// This is a high-performance alternative to string-based analysis,
/// providing accurate AST-based detection with proper span tracking.
pub fn parse_script_setup(source: &str) -> ScriptParseResult {
    parse_script_setup_with_generic(source, None)
}
