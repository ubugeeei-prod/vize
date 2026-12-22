//! NAPI binding for JSX/TSX compilation.
//!
//! Mirrors the SFC `compileSfc` binding: a `.jsx`/`.tsx` source string in,
//! generated render code + diagnostics out. The per-component
//! `"use vue:vapor"` / `"use vue:vdom"` directive prologue is handled inside
//! [`vize_atelier_jsx::compile_jsx`]; the `jsxMode` / `vapor` options here only
//! select the *default* mode for components without an explicit directive.
//!
//! Mode selection follows the project's `compiler.jsxMode` config: the explicit
//! `jsxMode` string (`"vdom"` / `"vapor"`) wins when present; otherwise the
//! legacy `vapor` bool applies for back-compat; otherwise the default is VDOM.
//! When `ssr` is true, that mode is kept as client-hydration metadata while
//! generated code is routed through JSX SSR output.
//!
//! FFI boundary code: uses std types for JavaScript interop.
#![expect(
    clippy::disallowed_types,
    reason = "N-API values cross the boundary as std `String`s"
)]
#![expect(
    clippy::disallowed_methods,
    reason = "N-API values cross the boundary as std `String`s"
)]
#![expect(
    clippy::disallowed_macros,
    reason = "N-API values cross the boundary as std `String`s"
)]

#[cfg(feature = "napi")]
use napi_derive::napi;
use vize_atelier_jsx::{
    HostScope, JsxCompatMode, JsxCompileConfig, JsxLang, JsxOutputMode, compile_jsx as jsx_compile,
};
use vize_l0::Allocator;

/// Options for [`compile_jsx`].
#[cfg_attr(feature = "napi", napi(object))]
#[derive(Default)]
pub struct JsxCompileOptionsNapi {
    /// Source filename, used to infer the language when `lang` is omitted.
    pub filename: Option<String>,
    /// Source language: `"jsx"` or `"tsx"`. Defaults to `"jsx"` (or is inferred
    /// from a `.tsx` `filename`).
    pub lang: Option<String>,
    /// Default output mode: `"vdom"` (default) or `"vapor"`. Mirrors the
    /// `compiler.jsxMode` config key and takes precedence over `vapor`.
    /// Per-component `"use vue:vapor"` / `"use vue:vdom"` directives override it.
    pub jsx_mode: Option<String>,
    /// Legacy default-mode toggle: `true` compiles components to Vapor, `false`
    /// (default) to VDOM. Kept for back-compat; prefer `jsxMode`. Ignored when
    /// `jsxMode` is set.
    pub vapor: Option<bool>,
    /// JSX semantics: `"native"` (default) or `"babel"`. Mirrors the
    /// `compiler.jsxCompat` config key (#3391). `"babel"` opts into
    /// `@vue/babel-plugin-jsx` semantics; it has no Vapor meaning and is
    /// diagnosed when combined with Vapor output.
    pub jsx_compat: Option<String>,
    /// Emit a v3 source map for the generated render code. When `true`, the
    /// result's `map` carries the map JSON; when `false` (default), `map` is
    /// `null` and no mapping work is done (#1533).
    pub source_map: Option<bool>,
    /// Emit SSR render code instead of client render code.
    pub ssr: Option<bool>,
    /// The component that renders a single-file component's own output, with the
    /// scope id of that file's scoped styles. Only client Vapor templates need
    /// it; the VDOM runtime adds the attribute itself.
    pub host_scope: Option<JsxHostScopeNapi>,
}

/// The scope id a host single-file component gives one of its JSX components.
#[cfg_attr(feature = "napi", napi(object))]
pub struct JsxHostScopeNapi {
    /// Name the component is bound to in the module.
    pub component: String,
    /// The scope attribute, e.g. `data-v-1a2b3c4d`.
    pub scope_id: String,
}

/// A JSX component's extracted `<style scoped>` block, surfaced to the bundler
/// plugins so a `.jsx`/`.tsx` component's scoped CSS reaches the same emission
/// path as SFC `<style>` blocks (#1495, #1533).
#[cfg_attr(feature = "napi", napi(object))]
pub struct JsxScopedStyleNapi {
    /// The generated scope id, e.g. `data-v-1a2b3c4d`. Already injected into the
    /// component's rendered elements; surfaced here so the bundler can name the
    /// emitted stylesheet deterministically.
    pub scope_id: String,
    /// The scoped-rewritten CSS, with the `data-v-<hash>` attribute already
    /// applied to selectors. A bundler emits this verbatim.
    pub css: String,
}

/// Result of [`compile_jsx`].
#[cfg_attr(feature = "napi", napi(object))]
pub struct JsxCompileResultNapi {
    /// Complete emitted module, including the deduplicated runtime helpers.
    /// Authored imports, declarations and exports are retained. Native component
    /// arrows use genuine Vue setup contracts; unrepresented native contexts
    /// return source diagnostics and an empty module.
    pub code: String,
    /// v3 source map (JSON) for `code`, present when requested for mappable
    /// output. Authored spans and generated JSX roots map against the complete
    /// original source.
    pub map: Option<String>,
    /// Error-severity diagnostic messages.
    pub errors: Vec<String>,
    /// Warning-severity diagnostic messages.
    pub warnings: Vec<String>,
    /// Extracted `<style scoped>` blocks across the module's components, in
    /// source order (#1495). Empty when no component had a `<style scoped>`. Each
    /// entry's CSS is already scope-rewritten; the bundler plugins emit it
    /// through the same path SFC styles use (#1533).
    pub scoped_styles: Vec<JsxScopedStyleNapi>,
}

/// Resolve the default JSX output mode from the binding options, following the
/// `compiler.jsxMode` precedence: an explicit `jsxMode` string wins, then the
/// legacy `vapor` bool, then VDOM. An unrecognized `jsxMode` string falls
/// through to the same `vapor`/VDOM fallback rather than erroring, so a stray
/// value never blocks compilation.
fn resolve_default_mode(jsx_mode: Option<&str>, vapor: Option<bool>) -> JsxOutputMode {
    if let Some(mode) = jsx_mode.and_then(JsxOutputMode::from_config_str) {
        return mode;
    }
    if vapor.unwrap_or(false) {
        JsxOutputMode::Vapor
    } else {
        JsxOutputMode::Vdom
    }
}

#[cfg(feature = "napi")]
#[napi(js_name = "compileJsx")]
pub fn compile_jsx(
    source: String,
    options: Option<JsxCompileOptionsNapi>,
) -> napi::Result<JsxCompileResultNapi> {
    // Compilation is infallible at this layer (errors surface as `errors` in the
    // result), so the `napi::Result` is always `Ok`. The work lives in
    // [`compile_jsx_impl`] so unit tests can exercise it without linking the
    // Node N-API runtime (a `napi::Result`/`napi::Error` would pull in N-API
    // symbols unavailable to a standalone test binary).
    Ok(compile_jsx_impl(source, options))
}

fn compile_jsx_impl(
    source: String,
    options: Option<JsxCompileOptionsNapi>,
) -> JsxCompileResultNapi {
    let opts = options.unwrap_or_default();

    let lang = match opts.lang.as_deref() {
        Some(lang) => JsxLang::from_lang(Some(lang)),
        None => match opts.filename.as_deref() {
            Some(filename) => JsxLang::from_path(filename),
            None => JsxLang::Jsx,
        },
    };

    let default_mode = resolve_default_mode(opts.jsx_mode.as_deref(), opts.vapor);

    // An unrecognized `jsxCompat` string falls back to `native` rather than
    // erroring, matching how an unrecognized `jsxMode` string is handled: a
    // stray value must never block compilation.
    let compat = opts
        .jsx_compat
        .as_deref()
        .and_then(JsxCompatMode::from_config_str)
        .unwrap_or_default();

    let mut config = JsxCompileConfig {
        default_mode,
        compat,
        ..Default::default()
    };
    config.ssr = opts.ssr.unwrap_or(false);
    // Every backend carries its genuine per-root source origins into the
    // complete authored module when maps are requested.
    config.vdom.source_map = opts.source_map.unwrap_or(false);

    config.vapor.host_scope = opts.host_scope.map(|host| HostScope {
        component: host.component.as_str().into(),
        scope_id: host.scope_id.as_str().into(),
    });

    let allocator = Allocator::new();
    let output = jsx_compile(&allocator, &source, lang, &config);

    // A single self-contained module: the deduplicated runtime-helper preamble
    // followed by every component's render code (the preamble is no longer
    // dropped, #1533).
    let code = output.module_code().as_str().to_string();
    let map = output.source_map().map(|map| map.to_string());

    let mut scoped_styles = Vec::new();
    for component in &output.components {
        if let Some(style) = component.scoped_style() {
            scoped_styles.push(JsxScopedStyleNapi {
                scope_id: style.scope_id.as_str().to_string(),
                css: style.css.as_str().to_string(),
            });
        }
    }

    let mut errors = Vec::new();
    let mut warnings = Vec::new();
    for diagnostic in &output.diagnostics {
        if diagnostic.is_error() {
            errors.push(diagnostic.message.as_str().to_string());
        } else {
            warnings.push(diagnostic.message.as_str().to_string());
        }
    }

    JsxCompileResultNapi {
        code,
        map,
        errors,
        warnings,
        scoped_styles,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn jsx_mode_takes_precedence_over_vapor() {
        assert_eq!(
            resolve_default_mode(Some("vapor"), Some(false)),
            JsxOutputMode::Vapor
        );
        assert_eq!(
            resolve_default_mode(Some("vdom"), Some(true)),
            JsxOutputMode::Vdom
        );
    }

    #[test]
    fn falls_back_to_vapor_bool_then_vdom() {
        assert_eq!(resolve_default_mode(None, Some(true)), JsxOutputMode::Vapor);
        assert_eq!(resolve_default_mode(None, Some(false)), JsxOutputMode::Vdom);
        assert_eq!(resolve_default_mode(None, None), JsxOutputMode::Vdom);
        assert_eq!(
            resolve_default_mode(Some("react"), Some(true)),
            JsxOutputMode::Vapor
        );
    }

    #[test]
    fn jsx_compat_defaults_to_native_and_changes_nothing() {
        // Omitting `jsxCompat` and passing `"native"` must produce identical output:
        // adding the option is not allowed to move existing consumers.
        let source = "const App = () => <div class={c}>{message}</div>;";
        let baseline = compile_jsx_impl(source.to_string(), None);
        let explicit = compile_jsx_impl(
            source.to_string(),
            Some(JsxCompileOptionsNapi {
                jsx_compat: Some("native".to_string()),
                ..Default::default()
            }),
        );
        assert_eq!(explicit.code, baseline.code);
        assert_eq!(explicit.errors, Vec::<String>::new());

        // An unrecognized value falls back to `native` rather than blocking the build.
        let stray = compile_jsx_impl(
            source.to_string(),
            Some(JsxCompileOptionsNapi {
                jsx_compat: Some("Babel".to_string()),
                ..Default::default()
            }),
        );
        assert_eq!(stray.code, baseline.code);
        assert_eq!(stray.errors, Vec::<String>::new());
    }

    #[test]
    fn jsx_compat_babel_with_vapor_reports_the_conflict() {
        let source = "const App = () => <div>{message}</div>;";
        let result = compile_jsx_impl(
            source.to_string(),
            Some(JsxCompileOptionsNapi {
                jsx_mode: Some("vapor".to_string()),
                jsx_compat: Some("babel".to_string()),
                ..Default::default()
            }),
        );
        assert_eq!(
            result.errors,
            vec![
                "compiler.jsxCompat: \"babel\" is not supported with Vapor output: \
             @vue/babel-plugin-jsx has no Vapor equivalent. Use jsxMode \"vdom\" for \
             babel compatibility, or drop jsxCompat to use Vize's own Vapor semantics."
                    .to_string()
            ]
        );
    }

    #[test]
    fn jsx_compile_result_surfaces_scoped_style_css() {
        let source = r#"
        const App = () => (
            <div class="box">
                <style scoped>{`.box { color: red }`}</style>
            </div>
        );
    "#;
        let result = compile_jsx_impl(source.to_string(), None);

        assert!(result.errors.is_empty(), "errors: {:?}", result.errors);
        let styles = result
            .scoped_styles
            .iter()
            .map(|style| (style.scope_id.as_str(), style.css.as_str()))
            .collect::<Vec<_>>();
        assert_eq!(
            styles,
            [("data-v-94896887", ".box[data-v-94896887]{ color: red }")]
        );
    }

    #[test]
    fn jsx_compile_result_has_no_scoped_styles_without_style_block() {
        let source = "const App = () => <div class=\"box\">hi</div>;";
        let result = compile_jsx_impl(source.to_string(), None);

        assert!(result.errors.is_empty(), "errors: {:?}", result.errors);
        assert!(result.scoped_styles.is_empty());
    }

    fn native_vdom_api_module_packet(
        source: &str,
        result: &JsxCompileResultNapi,
    ) -> serde_json::Value {
        serde_json::json!({"source":source,"scope":"complete pure Rust adapter DTO; no Node ABI execution credit","dto":{"code":result.code,"map":result.map,"errors":result.errors,"warnings":result.warnings,"scopedStyles":result.scoped_styles.iter().map(|style|serde_json::json!({"scopeId":style.scope_id,"css":style.css})).collect::<std::vec::Vec<_>>()}})
    }

    fn capture_native_vdom_api_module(label: &str, source: &str, result: &JsxCompileResultNapi) {
        let Some(directory) = std::env::var_os("VIZE_JSX_VDOM_NAPI_CAPTURE") else {
            return;
        };
        let directory = std::path::PathBuf::from(directory);
        std::fs::create_dir_all(&directory).expect("capture directory");
        let packet = native_vdom_api_module_packet(source, result);
        std::fs::write(
            directory.join(format!("{label}.json")),
            serde_json::to_vec_pretty(&packet).expect("whole DTO"),
        )
        .expect("preserve before assertion");
    }

    #[test]
    fn jsx_compile_result_includes_runtime_helper_preamble() {
        let source = "const App = () => <div>{message}</div>;\nexport default App;\n";
        let result = compile_jsx_impl(source.to_string(), None);
        capture_native_vdom_api_module("helper-module", source, &result);

        assert!(result.errors.is_empty(), "errors: {:?}", result.errors);
        // The helper import precedes the render that uses it.
        // Keep the complete historical text-child module as its original preimage.
        let historical_text_child_module = "import { toDisplayString as _toDisplayString, openBlock as _openBlock, \
             createElementBlock as _createElementBlock } from \"vue\"\n\n\
             const App = () => (() => {\n\
             return ((_ctx, _cache) => {\n  \
             return (_openBlock(), _createElementBlock(\"div\", null, _toDisplayString(message), 1 /* TEXT */))\n\
             })(undefined, [])\n\
             })();\n\
             export default App;\n";
        assert_ne!(result.code, historical_text_child_module);
        let expected: serde_json::Value = serde_json::from_str(include_str!(
            "../../../../tests/_fixtures/differential/jsx/child-values-6890-vdom-consumers/helper-module.json"
        ))
        .expect("complete actual hosted source-native adapter packet");
        assert_eq!(native_vdom_api_module_packet(source, &result), expected);
    }

    #[test]
    fn jsx_compile_result_wraps_block_body_setup_state() {
        let source = r#"
        import { computed, ref } from "vue";

        export const App = () => {
            const count = ref(0);
            const doubled = computed(() => count.value * 2);
            const increment = () => {
                count.value += 1;
            };

            return <button onClick={increment}>{doubled.value}</button>;
        };
    "#;
        let result = compile_jsx_impl(source.to_string(), None);
        capture_native_vdom_api_module("setup-module", source, &result);

        assert!(result.errors.is_empty(), "errors: {:?}", result.errors);
        // Setup state stays inside `setup()`; no separate `render` export.
        // Keep the complete historical text-child module as its original preimage.
        let historical_text_child_module = "import { toDisplayString as _toDisplayString, openBlock as _openBlock, \
             createElementBlock as _createElementBlock } from \"vue\"\n\n\
             import { defineComponent as _defineComponent } from \"vue\"\n\n        \
             import { computed, ref } from \"vue\";\n\n        \
             export const App = _defineComponent({\n\
             name: \"App\",\n\
             setup() {\n\n            \
             const count = ref(0);\n            \
             const doubled = computed(() => count.value * 2);\n            \
             const increment = () => {\n                \
             count.value += 1;\n            \
             };\n\n            \
             return (() => {\n\
             return ((_ctx, _cache) => {\n  \
             return (_openBlock(), _createElementBlock(\"button\", { onClick: increment }, \
             _toDisplayString(doubled.value), 9 /* TEXT, PROPS */, [\"onClick\"]))\n\
             })\n\
             })()\n\
             }\n\
             });\n    ";
        assert_ne!(result.code, historical_text_child_module);
        let expected: serde_json::Value = serde_json::from_str(include_str!(
            "../../../../tests/_fixtures/differential/jsx/child-values-6890-vdom-consumers/setup-module.json"
        ))
        .expect("complete actual hosted source-native adapter packet");
        assert_eq!(native_vdom_api_module_packet(source, &result), expected);
    }

    #[test]
    fn jsx_compile_result_surfaces_source_map_when_requested() {
        let source = "const App = () => <div>{message}</div>;\nexport default App;\n";
        let without = compile_jsx_impl(source.to_string(), None);
        assert!(without.map.is_none(), "no map unless requested");

        let with = compile_jsx_impl(
            source.to_string(),
            Some(JsxCompileOptionsNapi {
                source_map: Some(true),
                ..Default::default()
            }),
        );
        assert!(with.errors.is_empty(), "errors: {:?}", with.errors);
        let map = with.map.expect("a map is surfaced when requested");
        let decoded: serde_json::Value = serde_json::from_str(&map).expect("valid v3 source map");
        assert_eq!(decoded.get("version"), Some(&serde_json::json!(3)));
        assert_eq!(
            decoded.get("sourcesContent"),
            Some(&serde_json::json!([source]))
        );

        let multiple = "// 😀\r\nexport const A = () => <p>first</p>;\r\nexport default () => <i>second</i>;\r\n";
        let result = compile_jsx_impl(
            multiple.to_string(),
            Some(JsxCompileOptionsNapi {
                source_map: Some(true),
                ..Default::default()
            }),
        );
        assert_eq!(result.errors, Vec::<String>::new());
        let decoded: serde_json::Value =
            serde_json::from_str(&result.map.expect("composed native map")).expect("valid map");
        assert_eq!(
            decoded.get("sourcesContent"),
            Some(&serde_json::json!([multiple]))
        );
    }

    #[test]
    fn jsx_compile_result_supports_ssr_output() {
        let result = compile_jsx_impl(
            "const App = () => { return <div>{message}</div>; };".to_string(),
            Some(JsxCompileOptionsNapi {
                ssr: Some(true),
                source_map: Some(true),
                ..Default::default()
            }),
        );

        assert!(result.errors.is_empty(), "errors: {:?}", result.errors);
        insta::assert_snapshot!(
            "jsx_authored_ssr_dto_10701",
            serde_json::to_string_pretty(&serde_json::json!({
                "code": &result.code,
                "map": &result.map,
                "errors": &result.errors,
                "warnings": &result.warnings,
                "scopedStyles": result.scoped_styles.iter().map(|style| serde_json::json!({"scopeId":&style.scope_id,"css":&style.css})).collect::<Vec<_>>(),
            })).expect("complete NAPI result")
        );
        let decoded: serde_json::Value =
            serde_json::from_str(&result.map.expect("SSR module source map"))
                .expect("valid v3 map");
        assert_eq!(
            decoded.get("sourcesContent"),
            Some(&serde_json::json!([
                "const App = () => { return <div>{message}</div>; };"
            ]))
        );
    }
}
