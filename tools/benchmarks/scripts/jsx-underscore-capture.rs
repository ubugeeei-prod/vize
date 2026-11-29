use serde_json::json;
use vize_atelier_jsx::{compile_jsx, JsxCompatMode, JsxCompileConfig, JsxLang, JsxOutputMode};
use vize_l0::Allocator;

#[test]
fn capture_four_complete_modules() {
    let source = std::fs::read_to_string(std::env::var_os("VIZE_UNDERSCORE_INPUT").unwrap()).unwrap();
    let mut modules = Vec::new();
    for target in ["vdom", "vapor", "vdom-ssr", "vapor-ssr"] {
        let arena = Allocator::new();
        let output = compile_jsx(&arena, &source, JsxLang::Jsx, &JsxCompileConfig {
            compat: if std::env::var("VIZE_CAPTURE_COMPAT").as_deref() == Ok("babel") { JsxCompatMode::Babel } else { JsxCompatMode::Native },
            default_mode: if target.starts_with("vdom") { JsxOutputMode::Vdom } else { JsxOutputMode::Vapor },
            ssr: target.ends_with("ssr"),
            ..Default::default()
        });
        let errors: Vec<_> = output.diagnostics.iter().filter(|d| d.is_error()).map(|d| d.message.as_str()).collect();
        let warnings: Vec<_> = output.diagnostics.iter().filter(|d| !d.is_error()).map(|d| d.message.as_str()).collect();
        let styles: Vec<_> = output.components.iter().filter_map(|c| c.scoped_style()).map(|s| json!({"scopeId":s.scope_id,"css":s.css})).collect();
        modules.push(json!({"target":target,"code":output.module_code(),"errors":errors,"warnings":warnings,"scopedStyles":styles}));
    }
    let mut bytes = serde_json::to_vec_pretty(&modules).unwrap();
    bytes.push(b'\n');
    std::fs::write(std::env::var_os("VIZE_UNDERSCORE_OUTPUT").unwrap(), bytes).unwrap();
}
