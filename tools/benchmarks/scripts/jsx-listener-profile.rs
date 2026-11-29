use serde_json::json;
use std::{hint::black_box, time::Instant};
use vize_atelier_jsx::{
    JsxCompileConfig, JsxLang, JsxOutputMode, VaporCompileOptions, compile_jsx, compile_to_vapor,
};
use vize_l0::Allocator;

fn emit(source: &str, mode: &str) -> String {
    let arena = Allocator::new();
    if mode == "composed-vapor" {
        let output = compile_to_vapor(&arena, source, JsxLang::Jsx, VaporCompileOptions::default());
        assert!(!output.has_errors(), "{:?}", output.diagnostics);
        return output
            .components
            .into_iter()
            .map(|part| part.code.to_string())
            .collect();
    }
    let config = JsxCompileConfig {
        default_mode: if mode == "vdom" {
            JsxOutputMode::Vdom
        } else {
            JsxOutputMode::Vapor
        },
        ssr: mode == "vapor-ssr",
        ..Default::default()
    };
    let output = compile_jsx(&arena, source, JsxLang::Jsx, &config);
    assert!(!output.has_errors(), "{:?}", output.diagnostics);
    output.module_code().to_string()
}

fn arena_bytes(source: &str, mode: &str) -> usize {
    let arena = Allocator::new();
    if mode == "composed-vapor" {
        black_box(compile_to_vapor(&arena, source, JsxLang::Jsx, VaporCompileOptions::default()));
    } else {
        let config = JsxCompileConfig {
            default_mode: if mode == "vdom" { JsxOutputMode::Vdom } else { JsxOutputMode::Vapor },
            ssr: mode == "vapor-ssr",
            ..Default::default()
        };
        black_box(compile_jsx(&arena, source, JsxLang::Jsx, &config));
    }
    arena.allocated_bytes()
}

#[test]
fn capture_listener_profile() {
    let mut rows = Vec::new();
    let selected = std::env::var("VIZE_LISTENER_FILTER").ok();
    let mixed_focus = std::env::var_os("VIZE_LISTENER_MIXED_FOCUS").is_some();
    let iterations: usize = std::env::var("VIZE_LISTENER_ITERATIONS")
        .ok().map(|value| value.parse().unwrap()).unwrap_or(100);
    'cases: for count in [1, 32, 128] {
        for kind in ["values", "callbacks", "once"] {
            let callbacks = kind == "callbacks";
            let children = (0..count).map(|i| if kind == "once" {
            "<section v-once title={label}><p>{label}</p></section>".to_string()
        } else if callbacks {
            "<button onClickCapture={() => action()} onClickOnce={(e) => action(e)} onClickCapturePassive={function(e) { action(e) }}>x</button>".to_string()
        } else {
            format!("<button onClickCapture={{handlers[{i}]}} onClickOnce={{once[{i}]}} onClickCapturePassive={{passive[{i}]}}>x</button>")
        }).collect::<String>();
            let source = format!("const App = () => <main>{children}</main>;");
            for mode in ["vapor", "composed-vapor", "vdom", "vapor-ssr"] {
                if selected
                    .as_ref()
                    .is_some_and(|selected| selected != &format!("{count}:{kind}:{mode}"))
                {
                    continue;
                }
                let output = emit(&source, mode);
                let focused = count == 128 && kind == "values" && mode == "vapor-ssr";
                let iterations = if mixed_focus && !focused { 100 } else { iterations };
                for _ in 0..20 {
                    black_box(emit(black_box(&source), mode));
                }
                let mut samples = Vec::new();
                for _ in 0..9 {
                    let start = Instant::now();
                    for _ in 0..iterations {
                        black_box(emit(black_box(&source), mode));
                    }
                    samples.push(start.elapsed().as_nanos() as u64);
                }
                assert_eq!(output, emit(&source, mode));
                rows.push(json!({"count":count,"kind":kind,"callbacks":callbacks,"mode":mode,"source":source,"output":output,"iterations":iterations,"samplesNs":samples}));
                if mixed_focus && focused { break 'cases; }
            }
        }
    }
    // Run the separate arena observation only after every timed cell, so it
    // cannot alter the original mixed observer's allocation history.
    for row in &mut rows {
        let bytes = arena_bytes(row["source"].as_str().unwrap(), row["mode"].as_str().unwrap());
        row["arenaBytes"] = json!(bytes);
    }
    std::fs::write(
        std::env::var_os("VIZE_LISTENER_PROFILE").unwrap(),
        serde_json::to_vec_pretty(&rows).unwrap(),
    )
    .unwrap();
    eprintln!("Scope bytes: {}; ScopeData bytes: {}", std::mem::size_of::<vize_croquis::Scope>(), std::mem::size_of::<vize_croquis::ScopeData>());
}
