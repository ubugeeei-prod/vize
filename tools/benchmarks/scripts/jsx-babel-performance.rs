use serde_json::json;
use std::{hint::black_box, time::Instant};
use vize_atelier_jsx::{JsxCompatMode, JsxCompileConfig, JsxLang, JsxOutputMode, compile_jsx};
use vize_l0::Allocator;

fn config(mode: &str) -> JsxCompileConfig {
    JsxCompileConfig {
        default_mode: if mode.ends_with("vdom") { JsxOutputMode::Vdom } else { JsxOutputMode::Vapor },
        compat: if mode == "babel-vdom" { JsxCompatMode::Babel } else { JsxCompatMode::Native },
        ssr: mode == "vapor-ssr",
        ..Default::default()
    }
}

fn emit(source: &str, mode: &str) -> String {
    let arena = Allocator::new();
    let result = compile_jsx(&arena, source, JsxLang::Jsx, &config(mode));
    assert!(!result.has_errors(), "{:?}", result.diagnostics);
    result.module_code().to_string()
}

#[test]
fn capture_babel_performance() {
    let selected = std::env::var("VIZE_BABEL_FILTER").ok();
    let mut rows = Vec::new();
    for count in [1, 32, 128] {
        for kind in ["static", "raw", "fragment"] {
            let children = (0..count).map(|i| match kind {
                "static" => "<section class=\"fixed\"><span>fixed</span></section>".to_owned(),
                "raw" => format!("<section>{{state[{i}]}}</section>"),
                _ => format!("<><span>{{state[{i}]}}</span>{{others[{i}]}}</>"),
            }).collect::<String>();
            let source = format!("const App = () => <main>{children}</main>;");
            for mode in ["native-vdom", "babel-vdom", "vapor", "vapor-ssr"] {
                if selected.as_ref().is_some_and(|s| s != &format!("{count}:{kind}:{mode}")) { continue; }
                let output = emit(&source, mode);
                for _ in 0..20 { black_box(emit(black_box(&source), mode)); }
                let iterations = 100;
                let samples = (0..9).map(|_| {
                    let started = Instant::now();
                    for _ in 0..iterations { black_box(emit(black_box(&source), mode)); }
                    started.elapsed().as_nanos() as u64
                }).collect::<Vec<_>>();
                assert_eq!(output, emit(&source, mode));
                rows.push(json!({"count":count,"kind":kind,"mode":mode,"source":source,"output":output,"iterations":iterations,"samplesNs":samples}));
            }
        }
    }
    // Observe arena storage only after all timed cells.
    for row in &mut rows {
        let arena = Allocator::new();
        black_box(compile_jsx(&arena, row["source"].as_str().unwrap(), JsxLang::Jsx, &config(row["mode"].as_str().unwrap())));
        row["arenaBytes"] = json!(arena.allocated_bytes());
    }
    std::fs::write(std::env::var_os("VIZE_BABEL_PROFILE").unwrap(), serde_json::to_vec_pretty(&rows).unwrap()).unwrap();
}
