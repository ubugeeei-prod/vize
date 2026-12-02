//! Compiling lowered JSX/TSX into Vue VDOM render output.
//!
//! This reuses the existing Vize DOM compiler infrastructure rather than a
//! separate Babel-style emitter: the shared lowering layer produces a
//! [`RootNode`](vize_relief::RootNode), which is fed straight into
//! `vize_atelier_core`'s transform lane and codegen entry point — the same
//! route the SFC template path uses.
//!
//! Unlike SFC templates, JSX render functions are real closures over the
//! component's setup scope, so identifier expressions are **not** prefixed with
//! `_ctx.`. Static hoisting and handler caching default off for predictable,
//! `@vue/babel-plugin-jsx`-shaped output; callers can opt in.

#[cfg(test)]
mod import_policy_tests;
#[cfg(all(test, feature = "legacy-differential"))]
#[expect(clippy::expect_used, reason = "tests assert by panicking")]
mod l2_differential;
mod l2_emit;
pub(crate) use l2_emit::requires_actual_imports;

use vize_atelier_core::codegen::generate_with_vnode_factory_and_child_values;
use vize_atelier_core::lane::transform_with_jsx_compatibility;
use vize_atelier_core::options::{CodegenMode, CodegenOptions, TransformOptions};
// `CodegenMode::Module` is the only supported JSX target: JSX/TSX is authored
// for bundlers, and the runtime `Function` (with-block) mode emits an empty
// body under JSX's no-prefix closure model.
use crate::runtime_imports::{JsxDomRuntimeImports, RootDomRuntimeImports};
use vize_atelier_core::CompilerError;
use vize_atelier_core::lane::ScriptTables;
use vize_l0::{Allocator, String};
use vize_l4::targets::dom::artifact::DomEmitAliases;

use crate::diagnostics::JsxDiagnostic;
use crate::scoped::{ScopedStyle, build_scoped_style};
use crate::{ComponentSetupSpan, JsxLang, JsxOutputMode, LoweredRoot};

/// Options controlling JSX/TSX -> VDOM compilation.
///
/// Defaults keep `@vue/babel-plugin-jsx`-shaped output: no static hoisting, no
/// handler caching, no source map.
#[derive(Debug, Clone, Default)]
pub struct VdomCompileOptions {
    /// Hoist static subtrees out of the render function.
    pub hoist_static: bool,
    /// Cache inline event handlers.
    pub cache_handlers: bool,
    /// Emit a source map.
    pub source_map: bool,
}

/// One compiled component render expression.
pub struct VdomComponent {
    /// Enclosing component-function name, if resolved.
    pub component_name: Option<String>,
    /// Source spans for rebuilding block-body JSX components as stateful Vue
    /// components.
    pub component_setup: Option<ComponentSetupSpan>,
    /// Resolved output mode (defaults to [`JsxOutputMode::Vdom`]).
    pub mode: JsxOutputMode,
    /// Generated render code.
    pub code: String,
    /// Import/preamble section for runtime helpers.
    pub preamble: String,
    /// v3 source map (JSON) mapping the generated render code back to the JSX
    /// source, emitted only when [`VdomCompileOptions::source_map`] is set
    /// (#1533). `None` otherwise. The map's `mappings` cover the render
    /// expression; it does not account for a prepended preamble, so a consumer
    /// that inlines the preamble must offset accordingly (the bindings surface
    /// the map alongside a `preamble` kept structurally separate for exactly
    /// this reason).
    pub map: Option<String>,
    /// Extracted `<style scoped>` block (#1495): the generated scope id and the
    /// scoped-rewritten CSS. `None` when the component had no `<style scoped>`.
    /// A bundler emits this CSS to a stylesheet (deferred, #1533); the scope id
    /// is already injected into the render output's elements.
    pub scoped_style: Option<ScopedStyle>,
}

/// Result of compiling a JSX/TSX module to VDOM.
pub struct VdomOutput {
    /// One entry per outermost JSX render root, in source order.
    pub components: Vec<VdomComponent>,
    /// Parse, lowering, and transform diagnostics.
    pub diagnostics: Vec<JsxDiagnostic>,
}

#[derive(Debug, Clone, Copy)]
pub(crate) struct VdomCompatOptions<'a> {
    pub transform_on_helper: Option<&'a str>,
    pub object_slots_helpers: Option<(&'a str, &'a str)>,
    pub vnode_factory: Option<&'a str>,
    pub merge_props: bool,
    pub allow_static_v_model_arg_on_element: bool,
    pub custom_element_spans: &'a [(u32, u32)],
    pub dom_aliases: DomEmitAliases<'a>,
    pub jsx_compat: crate::JsxCompatMode,
}

impl Default for VdomCompatOptions<'_> {
    fn default() -> Self {
        Self {
            transform_on_helper: None,
            object_slots_helpers: None,
            vnode_factory: None,
            merge_props: true,
            allow_static_v_model_arg_on_element: false,
            custom_element_spans: &[],
            dom_aliases: DomEmitAliases::default(),
            jsx_compat: crate::JsxCompatMode::Native,
        }
    }
}

/// Additive actual-import result; the historical public output stays unchanged.
pub struct VdomOutputWithImports {
    pub output: VdomOutput,
    pub dom_runtime_imports: Vec<JsxDomRuntimeImports>,
}

impl VdomOutput {
    /// Whether any error-severity diagnostic was produced.
    pub fn has_errors(&self) -> bool {
        self.diagnostics.iter().any(JsxDiagnostic::is_error)
    }
}

/// Native raw-child admission errors cannot publish unlowered JSX.
/// The actual frontend compatibility choice preserves Babel recovery behavior.
pub(crate) fn has_child_admission_error(
    root: &LoweredRoot<'_>,
    diagnostics: &[JsxDiagnostic],
    compat: crate::JsxCompatMode,
) -> bool {
    let span = root.root.loc.span;
    !compat.is_babel()
        && root.vdom_value_children
        && diagnostics.iter().any(|diagnostic| {
            diagnostic.is_error() && span.start <= diagnostic.start && diagnostic.end <= span.end
        })
}

/// Compile a JSX/TSX module into Vue VDOM render functions.
pub fn compile_to_vdom(
    allocator: &Allocator,
    source: &str,
    lang: JsxLang,
    options: VdomCompileOptions,
) -> VdomOutput {
    compile_to_vdom_collecting::<false>(allocator, source, lang, options).output
}

pub fn compile_to_vdom_with_imports(
    allocator: &Allocator,
    source: &str,
    lang: JsxLang,
    options: VdomCompileOptions,
) -> VdomOutputWithImports {
    compile_to_vdom_collecting::<true>(allocator, source, lang, options)
}

fn compile_to_vdom_collecting<const COLLECT_IMPORTS: bool>(
    allocator: &Allocator,
    source: &str,
    lang: JsxLang,
    options: VdomCompileOptions,
) -> VdomOutputWithImports {
    let annotated = crate::runtime_aliases::lower_source_for_emit::<COLLECT_IMPORTS>(
        allocator,
        allocator.as_oxc(),
        source,
        lang,
        crate::LoweringOptions {
            compat: crate::JsxCompatMode::Native,
            default_mode: JsxOutputMode::Vdom,
            babel: crate::lower::BabelLoweringOptions {
                vdom_lane: true,
                ..Default::default()
            },
            preserve_slot_parameter_types: false,
        },
    );
    let lowered = annotated.output;
    let helper_overrides = annotated.aliases.helper_overrides();
    let aliases = annotated.aliases.emit_aliases(&helper_overrides);
    let mut dom_runtime_imports = Vec::new();
    let mut diagnostics = lowered.diagnostics;
    let is_ts = lang.is_typescript();

    // Park the script tables on the allocator so the transform can borrow them for `'a`.
    let script_tables: &ScriptTables =
        allocator.alloc_owned(ScriptTables::from_croquis(&lowered.analysis));

    let mut components = Vec::with_capacity(lowered.roots.len());
    for lowered_root in lowered.roots {
        let (component, imports) = compile_root_to_vdom_collecting::<COLLECT_IMPORTS>(
            allocator,
            lowered_root,
            script_tables,
            is_ts,
            &options,
            VdomCompatOptions::default(),
            &mut diagnostics,
            source,
            aliases,
        );
        if let Some(imports) = imports {
            dom_runtime_imports.push(imports.at(components.len()));
        }
        components.push(component);
    }

    VdomOutputWithImports {
        output: VdomOutput {
            components,
            diagnostics,
        },
        dom_runtime_imports,
    }
}

/// Compile a single already-lowered root to a VDOM [`VdomComponent`], appending
/// any transform diagnostics. Shared by [`compile_to_vdom`] and the mode-aware
/// dispatcher in [`crate::compile`].
#[cfg(test)]
#[expect(clippy::too_many_arguments, reason = "independent compile inputs")]
pub(crate) fn compile_root_to_vdom<'a>(
    allocator: &'a Allocator,
    lowered: LoweredRoot<'a>,
    script_tables: &ScriptTables,
    is_ts: bool,
    options: &VdomCompileOptions,
    compat: VdomCompatOptions<'_>,
    diagnostics: &mut Vec<JsxDiagnostic>,
    source: &'a str,
) -> VdomComponent {
    compile_root_to_vdom_collecting::<false>(
        allocator,
        lowered,
        script_tables,
        is_ts,
        options,
        compat,
        diagnostics,
        source,
        DomEmitAliases::default(),
    )
    .0
}

#[expect(clippy::too_many_arguments, reason = "independent compile inputs")]
pub(crate) fn compile_root_to_vdom_collecting<'a, const COLLECT_IMPORTS: bool>(
    allocator: &'a Allocator,
    lowered: LoweredRoot<'a>,
    script_tables: &ScriptTables,
    is_ts: bool,
    options: &VdomCompileOptions,
    compat: VdomCompatOptions<'_>,
    diagnostics: &mut Vec<JsxDiagnostic>,
    source: &'a str,
    aliases: DomEmitAliases<'_>,
) -> (VdomComponent, Option<RootDomRuntimeImports>) {
    let compat = VdomCompatOptions {
        dom_aliases: aliases,
        ..compat
    };
    let child_admission_error = has_child_admission_error(&lowered, diagnostics, compat.jsx_compat);
    let LoweredRoot {
        mut root,
        l2,
        vdom_value_children,
        mode,
        component_name,
        component_setup,
        scoped_css,
        // The style interpolation spans are consumed by the type checker
        // (`vize_canon`), not the VDOM scoping backend.
        scoped_style_exprs: _,
    } = lowered;

    // Extract + rewrite the `<style scoped>` CSS and derive the scope id, reusing
    // the SFC scope infrastructure. The id is injected into rendered elements by
    // the codegen via `CodegenOptions.scope_id` below.
    let scoped_style =
        scoped_css.map(|css| build_scoped_style(component_name.as_deref(), css.as_str()));

    if child_admission_error {
        return (
            VdomComponent {
                component_name,
                component_setup,
                mode: mode.unwrap_or(JsxOutputMode::Vdom),
                code: String::default(),
                preamble: String::default(),
                map: None,
                scoped_style,
            },
            None,
        );
    }

    let emit = match l2 {
        Ok(root)
            if root.native
                && (root.features.has_render_exprs()
                    || (compat.is_native_l2_surface()
                        && !options.hoist_static
                        && !options.cache_handlers
                        && l2_emit::requires_current_semantics(&root)
                        && l2_emit::render_expr::supported(&root.root))) =>
        {
            match l2_emit::render_expr::emit(
                allocator,
                root,
                is_ts,
                component_name.as_deref(),
                scoped_style.as_ref().map(|style| style.scope_id.as_str()),
                options,
                &compat,
            ) {
                Ok(emit) => Some(emit),
                Err(refusal) => {
                    diagnostics.push(refusal);
                    return (
                        VdomComponent {
                            component_name,
                            component_setup,
                            mode: mode.unwrap_or(JsxOutputMode::Vdom),
                            code: String::default(),
                            preamble: String::default(),
                            map: None,
                            scoped_style,
                        },
                        None,
                    );
                }
            }
        }
        l2 => l2_emit::try_emit_l2_vdom_collecting::<COLLECT_IMPORTS>(
            allocator,
            l2,
            is_ts,
            component_name.as_deref(),
            scoped_style.as_ref().map(|style| style.scope_id.as_str()),
            options,
            &compat,
        ),
    };
    if let Some(emit) = emit {
        return (
            VdomComponent {
                component_name,
                component_setup,
                mode: mode.unwrap_or(JsxOutputMode::Vdom),
                code: emit.code,
                preamble: emit.preamble,
                map: emit.map,
                scoped_style,
            },
            emit.imports,
        );
    }

    let transform_opts = TransformOptions {
        // JSX render fns close over the setup scope; don't prefix `_ctx.`.
        prefix_identifiers: false,
        hoist_static: options.hoist_static,
        cache_handlers: options.cache_handlers,
        is_ts,
        // Binding info is supplied via the script tables below; the
        // relief-side `binding_metadata` (a distinct type) is only needed
        // for SFC inline-mode ref unwrapping, which JSX closures don't use.
        binding_metadata: None,
        ..Default::default()
    };
    let errors = transform_with_jsx_compatibility(
        allocator,
        &mut root,
        transform_opts,
        Some(script_tables),
        compat.allow_static_v_model_arg_on_element,
        compat.custom_element_spans,
        Some(source),
    );
    diagnostics.extend(errors.iter().map(compiler_error_to_diagnostic));
    let has_spread_children = crate::spread_children::has_spread_children(&root);

    let codegen_opts = CodegenOptions {
        mode: CodegenMode::Module,
        source_map: options.source_map,
        component_name: component_name.clone(),
        is_ts,
        cache_handlers: options.cache_handlers,
        binding_metadata: None,
        // Inject the `data-v-<hash>` scope attribute into every rendered element
        // (the same codegen path SFC scoped styles use).
        scope_id: scoped_style.as_ref().map(|style| style.scope_id.clone()),
        ..Default::default()
    };
    // JSX spans address the complete authored module, not the root substring.
    if options.source_map {
        root.source = source;
    }
    let result = generate_with_vnode_factory_and_child_values(
        &root,
        codegen_opts,
        compat.vnode_factory,
        compat.merge_props,
        Some(source),
        vdom_value_children,
    );
    let mut preamble = result.preamble;
    if has_spread_children {
        crate::spread_children::import_spread_helpers(&mut preamble);
    }
    if let Some(helper) = compat.transform_on_helper
        && result.code.contains(helper)
    {
        if !preamble.is_empty() && !preamble.ends_with('\n') {
            preamble.push('\n');
        }
        preamble.push_str("import ");
        preamble.push_str(helper);
        preamble.push_str(" from \"@vue/babel-helper-vue-transform-on\"\n");
    }
    if let Some((is_slot, is_vnode)) = compat.object_slots_helpers
        && result.code.contains(is_slot)
    {
        if !preamble.is_empty() && !preamble.ends_with('\n') {
            preamble.push('\n');
        }
        preamble.push_str("import { isVNode as ");
        preamble.push_str(is_vnode);
        preamble.push_str(" } from \"vue\"\n");
        preamble.push_str("function ");
        preamble.push_str(is_slot);
        preamble.push_str("(s) {\n  return typeof s === 'function' || ");
        preamble.push_str("Object.prototype.toString.call(s) === '[object Object]' && !");
        preamble.push_str(is_vnode);
        preamble.push_str("(s);\n}\n");
    }

    (
        VdomComponent {
            component_name,
            component_setup,
            mode: mode.unwrap_or(JsxOutputMode::Vdom),
            code: result.code,
            preamble,
            map: result.map,
            scoped_style,
        },
        None,
    )
}

fn compiler_error_to_diagnostic(error: &CompilerError) -> JsxDiagnostic {
    let (start, end) = error
        .loc
        .as_ref()
        .map(|loc| (loc.span.start, loc.span.end))
        .unwrap_or((0, 0));
    JsxDiagnostic::error(error.message.as_str(), start, end)
}
