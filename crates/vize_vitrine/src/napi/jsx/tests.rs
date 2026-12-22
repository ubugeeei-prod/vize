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

fn native_vdom_api_module_packet(source: &str, result: &JsxCompileResultNapi) -> serde_json::Value {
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
        "../../../../../tests/_fixtures/differential/jsx/child-values-6890-vdom-consumers/helper-module.json"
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
        "../../../../../tests/_fixtures/differential/jsx/child-values-6890-vdom-consumers/setup-module.json"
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

    let multiple =
        "// 😀\r\nexport const A = () => <p>first</p>;\r\nexport default () => <i>second</i>;\r\n";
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
        serde_json::from_str(&result.map.expect("SSR module source map")).expect("valid v3 map");
    assert_eq!(
        decoded.get("sourcesContent"),
        Some(&serde_json::json!([
            "const App = () => { return <div>{message}</div>; };"
        ]))
    );
}

#[test]
fn a_syntax_error_has_its_place_in_the_source() {
    let source = "const label = \"é\";\nexport default () => <p>é<em>{label + }</em></p>;\n";
    let result = compile_jsx_impl(source.to_string(), None);
    assert_eq!(result.errors, ["Unexpected token"]);
    assert_eq!(
        result.error_details,
        Some(vec![JsxErrorDetailNapi {
            message: "Unexpected token".to_string(),
            line: Some(2),
            // `é` is one UTF-16 column wide.
            column: Some(38),
            end_line: Some(2),
            end_column: Some(39),
        }])
    );
}

#[test]
fn a_compile_without_errors_has_no_details() {
    let source = "export default () => <p>ok</p>;";
    let result = compile_jsx_impl(source.to_string(), None);
    assert_eq!(result.error_details, None);
}
