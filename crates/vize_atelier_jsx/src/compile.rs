//! Mode-aware JSX/TSX compilation (#1496).
//!
//! The module is lowered once, then each render root is routed to VDOM, Vapor,
//! or SSR according to the configured default and any directive prologue.

mod authored_module;
mod babel;
mod component;
#[cfg(test)]
mod import_policy_tests;
mod preamble;
mod render_exports;
#[cfg(test)]
mod tests;

use vize_atelier_core::lane::ScriptTables;
use vize_croquis::Croquis;
use vize_l0::{Allocator, String};

use crate::compat::{JsxCompatMode, unsupported_with_vapor};
use crate::diagnostics::JsxDiagnostic;
use crate::lower::BabelLoweringOptions;
use crate::runtime_imports::JsxDomRuntimeImports;
use crate::spread_children::reject_spread_children;
use crate::ssr::{SsrLane, compile_root_with_origins};
use crate::vapor::{VaporCompileOptions, compile_root_to_vapor_with_origins};
use crate::vdom::{VdomCompatOptions, VdomCompileOptions, compile_root_to_vdom_collecting};
use crate::{JsxLang, JsxOutputMode};

use self::preamble::merge_component_preambles;

use self::babel::{
    collision_free_object_slot_helpers, collision_free_transform_on_helper, resolve_vnode_factory,
};

pub use self::babel::{
    BabelIsCustomElement, BabelJsxCustomizations, compile_jsx_with_babel_customizations,
    compile_jsx_with_babel_merge_props, compile_jsx_with_babel_object_slots,
    compile_jsx_with_babel_options, compile_jsx_with_babel_pragma,
    compile_jsx_with_babel_pragma_and_merge_props,
};
pub use component::JsxComponent;

/// Options matching the opt-in switches exposed by `@vue/babel-plugin-jsx`.
///
/// These are intentionally separate from [`JsxCompileConfig`] so adding Babel
/// compatibility options remains additive for callers that construct that
/// configuration with a struct literal. They only take effect when
/// [`JsxCompileConfig::compat`] is [`JsxCompatMode::Babel`].
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct BabelJsxOptions {
    /// Transform `on={{ click: handler }}` and `nativeOn={listeners}` objects
    /// into Vue listener props, matching Babel's `transformOn: true` option.
    pub transform_on: bool,
}

/// Configuration for mode-aware JSX compilation.
#[derive(Debug, Clone, Default)]
pub struct JsxCompileConfig {
    /// Default output mode applied to components without an explicit
    /// `"use vue:vapor"` / `"use vue:vdom"` directive.
    pub default_mode: JsxOutputMode,
    /// Which JSX semantics to compile with (#3391). Defaults to
    /// [`JsxCompatMode::Native`]; `compiler.jsxCompat: "babel"` opts into
    /// `@vue/babel-plugin-jsx` semantics. Compat mode has no Vapor meaning and
    /// is diagnosed when combined with Vapor output.
    pub compat: JsxCompatMode,
    /// Emit server-side render functions instead of client VDOM/Vapor code.
    ///
    /// The resolved VDOM/Vapor mode is still recorded on each component as
    /// client-hydration metadata, but code generation is routed through the
    /// shared SSR backend.
    pub ssr: bool,
    /// Options for components compiled to VDOM.
    pub vdom: VdomCompileOptions,
    /// Options for components compiled to Vapor.
    pub vapor: VaporCompileOptions,
}

/// Result of mode-aware JSX/TSX compilation.
pub struct JsxCompileOutput {
    /// One entry per outermost JSX render root, in source order.
    pub components: Vec<JsxComponent>,
    /// Authored module with JSX roots replaced at their original source spans.
    module: String,
    module_map: Option<String>,
    /// Parse, lowering, and transform diagnostics.
    pub diagnostics: Vec<JsxDiagnostic>,
}

/// Additive canonical DOM import packets, with the historical output unchanged.
pub struct JsxCompileWithImports {
    pub output: JsxCompileOutput,
    pub dom_runtime_imports: Vec<JsxDomRuntimeImports>,
}

impl JsxCompileOutput {
    /// Whether any error-severity diagnostic was produced.
    pub fn has_errors(&self) -> bool {
        self.diagnostics.iter().any(JsxDiagnostic::is_error)
    }

    /// Emit a module with deduplicated runtime imports. VDOM output preserves
    /// authored declarations, exports and lexical scopes. Native component arrows
    /// use their backend's Vue setup contract. Per-component render code remains
    /// available in `components`.
    pub fn module_code(&self) -> String {
        self.module.clone()
    }

    /// The composed v3 source map for authored modules when requested, including
    /// authored source and every generated render root.
    pub fn source_map(&self) -> Option<&str> {
        self.module_map.as_deref()
    }
}

/// Resolve the effective output mode for a component: an explicit per-component
/// directive wins, otherwise the configured default applies.
pub fn resolve_mode(
    component: Option<JsxOutputMode>,
    default_mode: JsxOutputMode,
) -> JsxOutputMode {
    component.unwrap_or(default_mode)
}

/// Compile a JSX/TSX module, routing each component to VDOM or Vapor per the
/// resolved output mode.
pub fn compile_jsx(
    allocator: &Allocator,
    source: &str,
    lang: JsxLang,
    config: &JsxCompileConfig,
) -> JsxCompileOutput {
    compile_jsx_with_babel_options(allocator, source, lang, config, &BabelJsxOptions::default())
}

/// Compile with the complete actual imports for each canonical DOM root.
pub fn compile_jsx_with_imports(
    allocator: &Allocator,
    source: &str,
    lang: JsxLang,
    config: &JsxCompileConfig,
) -> JsxCompileWithImports {
    compile_jsx_collecting::<true>(
        allocator,
        source,
        lang,
        config,
        &BabelJsxOptions::default(),
        BabelJsxCustomizations::default(),
    )
}

/// All existing Babel options, with additive canonical DOM import packets.
pub fn compile_jsx_with_babel_customizations_and_imports(
    allocator: &Allocator,
    source: &str,
    lang: JsxLang,
    config: &JsxCompileConfig,
    babel_options: &BabelJsxOptions,
    customizations: BabelJsxCustomizations<'_>,
) -> JsxCompileWithImports {
    compile_jsx_collecting::<true>(
        allocator,
        source,
        lang,
        config,
        babel_options,
        customizations,
    )
}

pub(crate) fn compile_jsx_with_babel_customizations_inner(
    allocator: &Allocator,
    source: &str,
    lang: JsxLang,
    config: &JsxCompileConfig,
    babel_options: &BabelJsxOptions,
    customizations: BabelJsxCustomizations<'_>,
) -> JsxCompileOutput {
    compile_jsx_collecting::<false>(
        allocator,
        source,
        lang,
        config,
        babel_options,
        customizations,
    )
    .output
}

fn compile_jsx_collecting<const COLLECT_IMPORTS: bool>(
    allocator: &Allocator,
    source: &str,
    lang: JsxLang,
    config: &JsxCompileConfig,
    babel_options: &BabelJsxOptions,
    customizations: BabelJsxCustomizations<'_>,
) -> JsxCompileWithImports {
    let transform_on_helper =
        (config.compat.is_babel() && babel_options.transform_on && !config.ssr)
            .then(|| collision_free_transform_on_helper(source));
    let object_slot_helpers =
        (config.compat.is_babel() && !config.ssr && customizations.enable_object_slots)
            .then(|| collision_free_object_slot_helpers(source));
    let merge_props = !config.compat.is_babel() || config.ssr || customizations.merge_props;
    let is_custom_element = if config.compat.is_babel() && !config.ssr {
        customizations.is_custom_element
    } else {
        None
    };
    let annotated = crate::runtime_aliases::lower_source_for_emit::<COLLECT_IMPORTS>(
        allocator,
        allocator.as_oxc(),
        source,
        lang,
        crate::LoweringOptions {
            compat: config.compat,
            default_mode: config.default_mode,
            preserve_slot_parameter_types: false,
            babel: BabelLoweringOptions {
                vapor_client: if !config.ssr && !config.vapor.ssr {
                    crate::lower::VaporClientTarget::SelectedVapor
                } else {
                    crate::lower::VaporClientTarget::Disabled
                },
                vdom_compat: !config.ssr,
                transform_on_helper: transform_on_helper.as_deref(),
                object_slots_helper: object_slot_helpers
                    .as_ref()
                    .map(|helpers| helpers.is_slot.as_str()),
                is_custom_element,
                vdom_lane: !config.ssr,
            },
        },
    );
    let lowered = annotated.output;
    let custom_element_spans = annotated.custom_element_spans;
    let helper_overrides = annotated.aliases.helper_overrides();
    let aliases = annotated.aliases.emit_aliases(&helper_overrides);
    let mut dom_runtime_imports = Vec::new();
    let mut diagnostics = lowered.diagnostics;
    let child_admission_error = lowered.roots.iter().any(|root| {
        resolve_mode(root.mode, config.default_mode) == JsxOutputMode::Vdom
            && crate::vdom::has_child_admission_error(root, &diagnostics, config.compat)
    });
    let is_ts = lang.is_typescript();
    let has_vdom_root = !config.ssr
        && lowered
            .roots
            .iter()
            .any(|root| resolve_mode(root.mode, config.default_mode) == JsxOutputMode::Vdom);
    let vnode_factory = resolve_vnode_factory(
        customizations.pragma,
        config.compat.is_babel() && has_vdom_root,
        &mut diagnostics,
    );

    // Park the analysis on the allocator so the transforms can borrow it.
    let analysis: &Croquis = allocator.alloc_owned(lowered.analysis);
    let script_tables: &ScriptTables = allocator.alloc_owned(ScriptTables::from_croquis(analysis));

    let mut bindings = (config.ssr
        || lowered
            .roots
            .iter()
            .any(|root| resolve_mode(root.mode, config.default_mode) == JsxOutputMode::Vapor))
    .then(|| {
        vize_l0::profile!(
            "atelier.jsx.module.binding_metadata",
            crate::emission::bindings(analysis)
        )
    });
    let mut ssr_options = vize_atelier_ssr::SsrCompilerOptions {
        binding_metadata: if config.ssr || config.vapor.ssr {
            bindings.take()
        } else {
            None
        },
        is_ts,
        ..Default::default()
    };
    let mut origins = Vec::with_capacity(lowered.roots.len());
    let mut components = Vec::with_capacity(lowered.roots.len());
    let mut spans = Vec::with_capacity(lowered.roots.len());
    for mut lowered_root in lowered.roots {
        spans.push((
            lowered_root.root.loc.span.start,
            lowered_root.root.loc.span.end,
        ));
        let mut origin = crate::emission::RootSourceMap::default();
        let resolved_mode = resolve_mode(lowered_root.mode, config.default_mode);
        let root_is_ssr = config.ssr || (config.vapor.ssr && resolved_mode == JsxOutputMode::Vapor);
        let component = if root_is_ssr {
            if !config.ssr && config.compat.is_babel() {
                let loc = &lowered_root.root.loc;
                diagnostics.push(unsupported_with_vapor(loc.span.start, loc.span.end));
            }
            reject_spread_children(allocator, &mut lowered_root.root, &mut diagnostics);
            let (component, map) = compile_root_with_origins(
                allocator,
                lowered_root,
                script_tables,
                config.default_mode,
                source,
                SsrLane::Plan,
                &mut diagnostics,
                &mut ssr_options,
                config.vdom.source_map,
                true,
            );
            origin = map;
            JsxComponent::Ssr(component)
        } else {
            let mode = resolved_mode;
            let rejected_spread = mode == JsxOutputMode::Vapor
                && reject_spread_children(allocator, &mut lowered_root.root, &mut diagnostics);
            // Compat mode is a vdom-only contract: `@vue/babel-plugin-jsx` has
            // no Vapor output shape to be compatible with. Diagnose rather than
            // silently ignore the request, and keep compiling so the caller
            // still gets output alongside the error.
            if config.compat.is_babel() && mode == JsxOutputMode::Vapor {
                let loc = &lowered_root.root.loc;
                diagnostics.push(unsupported_with_vapor(loc.span.start, loc.span.end));
            }
            match mode {
                JsxOutputMode::Vdom => {
                    let (component, imports) = compile_root_to_vdom_collecting::<COLLECT_IMPORTS>(
                        allocator,
                        lowered_root,
                        script_tables,
                        is_ts,
                        &config.vdom,
                        VdomCompatOptions {
                            transform_on_helper: transform_on_helper.as_deref(),
                            object_slots_helpers: object_slot_helpers.as_ref().map(|helpers| {
                                (helpers.is_slot.as_str(), helpers.is_vnode.as_str())
                            }),
                            vnode_factory,
                            merge_props,
                            allow_static_v_model_arg_on_element: config.compat.is_babel(),
                            custom_element_spans: &custom_element_spans,
                            dom_aliases: aliases,
                            jsx_compat: config.compat,
                        },
                        &mut diagnostics,
                        source,
                        aliases,
                    );
                    if let Some(imports) = imports {
                        dom_runtime_imports.push(imports.at(components.len()));
                    }
                    JsxComponent::Vdom(component)
                }
                JsxOutputMode::Vapor => {
                    let (component, map) = compile_root_to_vapor_with_origins(
                        allocator,
                        lowered_root,
                        script_tables,
                        &config.vapor,
                        source,
                        &mut diagnostics,
                        bindings.as_ref(),
                        config.vdom.source_map,
                        !rejected_spread,
                    );
                    origin = map;
                    JsxComponent::Vapor(component)
                }
            }
        };
        origins.push(origin);
        components.push(component);
    }

    let preamble = match merge_component_preambles(&components, &dom_runtime_imports) {
        Ok(preamble) => preamble,
        Err(diagnostic) => {
            diagnostics.push(diagnostic);
            return JsxCompileWithImports {
                output: JsxCompileOutput {
                    components,
                    module: String::default(),
                    module_map: None,
                    diagnostics,
                },
                dom_runtime_imports,
            };
        }
    };
    // Native module admission must not cascade a second ownership diagnostic
    // after lowering already rejected the root. Keep original diagnostics and
    // per-component producer packets, but publish no executable native module.
    let (module, module_map) = if child_admission_error
        || (diagnostics.iter().any(JsxDiagnostic::is_error)
            && components
                .iter()
                .any(|component| !matches!(component, JsxComponent::Vdom(_))))
    {
        (String::default(), None)
    } else {
        match vize_l0::profile!(
            "atelier.jsx.module.assemble",
            authored_module::emit(
                &components,
                &origins,
                &spans,
                &preamble,
                source,
                lang,
                config.vdom.source_map,
            )
        ) {
            Ok(Some(module)) => module,
            Ok(None) => (render_exports::module_code(&components, preamble), None),
            Err(diagnostic) => {
                diagnostics.push(diagnostic);
                (String::default(), None)
            }
        }
    };
    JsxCompileWithImports {
        output: JsxCompileOutput {
            components,
            module,
            module_map,
            diagnostics,
        },
        dom_runtime_imports,
    }
}
