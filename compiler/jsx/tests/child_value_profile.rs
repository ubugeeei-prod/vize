//! Identical optimized before/after observer for the public JSX compiler.
#![expect(
    clippy::disallowed_macros,
    clippy::disallowed_types,
    reason = "measurement packets retain complete public outputs and raw timings"
)]

use serde_json::json;
use std::{hint::black_box, time::Instant};
use vize_compiler_jsx::{JsxCompatMode, JsxCompileConfig, JsxLang, JsxOutputMode, compile_jsx};
use vize_shared_lib::Allocator;

#[test]
fn capture_child_value_compiler_profile() {
    let Some(path) = std::env::var_os("VIZE_JSX_CHILD_VALUE_PROFILE_CAPTURE") else {
        return;
    };
    let mut rows = Vec::new();
    for (name, source) in [
        (
            "plain",
            "export const App = () => { return <section id={state.id}><h1>{state.title}</h1><p>{state.value}</p></section>; };",
        ),
        (
            "mixed",
            "export const App = () => { return <section id={state.id}><h1>Title: {state.title}!</h1><p>Value: {state.value}.</p></section>; };",
        ),
        (
            "slots",
            "export const App = () => { return <FixtureCard title=\"t\">{{ default: () => state.value, header: () => state.title }}</FixtureCard>; };",
        ),
    ] {
        for (target, compat, mode, ssr) in [
            (
                "native-vdom",
                JsxCompatMode::Native,
                JsxOutputMode::Vdom,
                false,
            ),
            (
                "babel-vdom",
                JsxCompatMode::Babel,
                JsxOutputMode::Vdom,
                false,
            ),
            ("vapor", JsxCompatMode::Native, JsxOutputMode::Vapor, false),
            ("vdom-ssr", JsxCompatMode::Native, JsxOutputMode::Vdom, true),
            (
                "vapor-ssr",
                JsxCompatMode::Native,
                JsxOutputMode::Vapor,
                true,
            ),
        ] {
            let config = JsxCompileConfig {
                compat,
                default_mode: mode,
                ssr,
                ..Default::default()
            };
            let compile = || {
                let allocator = Allocator::new();
                let output = compile_jsx(&allocator, black_box(source), JsxLang::Jsx, &config);
                assert!(
                    !output.has_errors(),
                    "{name}/{target}: {:?}",
                    output.diagnostics
                );
                black_box(output.components.len());
            };
            let allocator = Allocator::new();
            let output = compile_jsx(&allocator, source, JsxLang::Jsx, &config);
            assert!(
                !output.has_errors(),
                "{name}/{target}: {:?}",
                output.diagnostics
            );
            for _ in 0..50 {
                compile();
            }
            let mut samples = Vec::new();
            for _ in 0..3 {
                let start = Instant::now();
                for _ in 0..500 {
                    compile();
                }
                samples.push(start.elapsed().as_nanos() as u64);
            }
            rows.push(json!({
                "case": name, "target": target, "source": source,
                "code": output.module_code(), "iterationsPerSample": 500,
                "samplesNs": samples,
            }));
        }
    }
    std::fs::write(path, serde_json::to_vec_pretty(&rows).unwrap()).unwrap();
}
