//! Real public TSRX module captures for independent upstream runtime oracles.

use serde_json::{Value, json};
use vize_l4::lang::tsrx::{Code, CompileOptions, EmitIssue, Target, compile};

const CASES: &str = include_str!("fixtures/tsrx-targets.json");

#[test]
fn original_static_target_modules_produce_complete_public_packets() {
    let fixtures: Value = serde_json::from_str(CASES).unwrap();
    let mut captures = Vec::new();
    for row in fixtures["rows"].as_array().unwrap() {
        let source = row["source"].as_str().unwrap();
        for target in row["targets"].as_array().unwrap() {
            let target = match target.as_str().unwrap() {
                "ssr" => Target::Ssr,
                "vapor" => Target::Vapor,
                other => panic!("unknown case target {other}"),
            };
            let options = CompileOptions {
                filename: "Original.tsrx",
                target,
                source_map: false,
                erase_types: false,
            };
            let output = compile(source, &options).unwrap();
            assert_eq!(output.map, None);
            #[cfg(feature = "retained-tsrx")]
            vize_l1_to_l2::lower::tsrx::with_prepared(source, |prepared| {
                assert_eq!(
                    vize_l4::lang::tsrx::compile_prepared(prepared, &options),
                    Ok(output.clone()),
                );
            });
            captures.push(json!({
                "id": row["id"], "source": source, "template": row["template"],
                "target": if target == Target::Ssr { "ssr" } else { "vapor" },
                "code": output.code.as_str(), "map": output.map,
                "setupCounter": row["setupCounter"].as_bool().unwrap_or(false),
                "exportName": row["exportName"].as_str().unwrap_or("App"),
            }));
        }
    }
    assert_eq!(captures.len(), 17);
    assert_eq!(
        captures.iter().filter(|row| row["target"] == "ssr").count(),
        9
    );
    assert_eq!(
        captures
            .iter()
            .filter(|row| row["target"] == "vapor")
            .count(),
        8
    );
    if let Some(path) = std::env::var_os("VIZE_TSRX_TARGET_CAPTURE") {
        let packet = json!({ "schema": "vize.tsrx.original-target-capture", "version": 1, "rows": captures });
        std::fs::write(path, serde_json::to_vec(&packet).unwrap()).unwrap();
    }
}

#[test]
fn dynamic_target_refusals_keep_the_original_expression_span() {
    let source = "export function App({ value }) @{ <span>{value}</span> }\n";
    for (target, issue) in [
        (Target::Ssr, EmitIssue::Ssr),
        (Target::Vapor, EmitIssue::Vapor),
    ] {
        let result = compile(
            source,
            &CompileOptions {
                filename: "Dynamic.tsrx",
                target,
                source_map: false,
                erase_types: false,
            },
        )
        .unwrap_err();
        let [diagnostic] = result.diagnostics.as_slice() else {
            panic!("one complete refusal");
        };
        assert_eq!(diagnostic.code, Code::Emit(issue));
        assert_eq!(
            source.get(diagnostic.start as usize..diagnostic.end as usize),
            Some("{value}")
        );
    }
}

#[test]
fn vapor_multiple_root_lifecycle_remains_a_whole_component_refusal() {
    let source = "export function App() @{ <><span>one</span><small>two</small></> }\n";
    let failure = compile(
        source,
        &CompileOptions {
            filename: "Fragment.tsrx",
            target: Target::Vapor,
            source_map: false,
            erase_types: false,
        },
    )
    .unwrap_err();
    let [diagnostic] = failure.diagnostics.as_slice() else {
        panic!("one complete refusal");
    };
    assert_eq!(
        diagnostic.code,
        Code::Emit(EmitIssue::VaporFragmentLifecycle)
    );
    assert_eq!(
        source.get(diagnostic.start as usize..diagnostic.end as usize),
        Some("@{ <><span>one</span><small>two</small></> }")
    );
}

#[test]
fn source_bindings_cannot_shadow_target_assembly() {
    for (target, source) in [
        (Target::Vapor, "export function App(render) @{ <div /> }"),
        (
            Target::Vapor,
            "export function App() @{ const render = 1; <div /> }",
        ),
        (
            Target::Vapor,
            "const _template = 1; export function App() @{ <div /> }",
        ),
        (
            Target::Vapor,
            "export function App(_tsrxComponent) @{ <div /> }",
        ),
        (
            Target::Ssr,
            "const _ssrRenderAttrs = 1; export function App() @{ <div /> }",
        ),
        (
            Target::Ssr,
            "export function App(_withSsrRender) @{ <div /> }",
        ),
        (
            Target::Vapor,
            "import type { Thing as _template } from 'pkg'; export function App() @{ <div /> }",
        ),
        (
            Target::Ssr,
            "import type { Thing as _ssrRenderAttrs } from 'pkg'; export function App() @{ <div /> }",
        ),
    ] {
        let failure = compile(
            source,
            &CompileOptions {
                filename: "Bindings.tsrx",
                target,
                source_map: false,
                erase_types: false,
            },
        )
        .unwrap_err();
        let [diagnostic] = failure.diagnostics.as_slice() else {
            panic!("one complete refusal");
        };
        assert_eq!(
            (diagnostic.code.clone(), diagnostic.start, diagnostic.end),
            (Code::Emit(EmitIssue::GeneratedName), 0, 0)
        );
    }
}

#[test]
fn a_host_only_module_has_no_generated_target_bindings() {
    let source = "import type { Thing as _defineVaporComponent } from 'pkg';\nexport type Only = { x: string };\n";
    for target in [Target::Ssr, Target::Vapor] {
        let result = compile(
            source,
            &CompileOptions {
                filename: "Only.tsrx",
                target,
                source_map: false,
                erase_types: false,
            },
        )
        .unwrap();
        assert_eq!(result.code.as_str(), source);
        assert_eq!(result.map, None);
    }
}
