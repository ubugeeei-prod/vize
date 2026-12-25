#![cfg(all(feature = "original-scss-products", not(target_arch = "wasm32")))]
#![expect(
    clippy::disallowed_types,
    clippy::disallowed_macros,
    clippy::unwrap_used,
    reason = "authored native SCSS inputs and complete independent oracle packets"
)]

use serde::Deserialize;
use serde_json::{Value, json};
use vize_compiler_emitter::{targets::css_rules, write::EmitDocument};
use vize_compiler_sfc::scss::ScssProducts;
use vize_ir_l1::{
    container::vue::{DescriptorOptions, Vue},
    css::lang::StyleLanguage,
};
use vize_ir_l2::lang::scss::{ScssProgram, ScssRefusal};
use vize_shared_lib::{
    Allocator, SourceBlock, Span,
    config::{VueDialect, VueVersion},
};

#[derive(Deserialize)]
struct Comparison {
    id: String,
    body: String,
    old_accepted: bool,
    values: Option<Vec<String>>,
    bindings: Option<Vec<usize>>,
    missing_use: Option<usize>,
}
#[derive(Deserialize)]
struct Refusal {
    id: String,
    body: String,
    reason: String,
    marker: String,
}
#[derive(Deserialize)]
struct Edge {
    id: String,
    body: String,
}
#[derive(Deserialize)]
struct Fixtures {
    comparisons: Vec<Comparison>,
    refusals: Vec<Refusal>,
    old_refusals: Vec<String>,
    old_positive: String,
    edge: Edge,
}

fn fixtures() -> Fixtures {
    serde_json::from_str(include_str!("scss_local_variables/cases.json")).unwrap()
}

fn source(body: &str, scoped: bool) -> String {
    let scoped = if scoped { " scoped" } else { "" };
    format!("<template>雪😀</template>\r\n<style lang='scss'{scoped}>\r\n{body}</style>")
}

fn block<'a>(arena: &'a Allocator, source: &'a str) -> SourceBlock<'a> {
    let owner = Vue.observe_descriptor(
        arena,
        source,
        DescriptorOptions {
            version: VueVersion::V3,
            dialect: VueDialect::Vue,
            template: Default::default(),
        },
    );
    owner.admitted().unwrap().styles().next().unwrap().block()
}

fn lower(block: SourceBlock<'_>, locals: bool) -> Result<ScssProgram<'_>, ScssRefusal> {
    StyleLanguage::Scss.with_original_structure(block, |style| {
        if locals {
            ScssProgram::lower_with_local_variables(style)
        } else {
            ScssProgram::lower(style)
        }
    })
}

fn refusal(error: ScssRefusal) -> (&'static str, Span) {
    match error {
        ScssRefusal::Value(span) => ("Value", span),
        ScssRefusal::Statement(span) => ("Statement", span),
        ScssRefusal::Comment(span) => ("Comment", span),
        ScssRefusal::MissingVariable(span) => ("MissingVariable", span),
        other => panic!("unexpected authored refusal: {other:?}"),
    }
}

fn snapshot(program: &ScssProgram<'_>, source: &str) -> Value {
    let mut css = EmitDocument::new(true);
    css_rules::append(&mut css, program);
    json!({
        "css": css.as_str(),
        "map": serde_json::from_str::<Value>(&css.source_map("Local.scss.vue", source)).unwrap(),
        "rules": program.runs().iter().map(|run| json!({
            "selector": run.selector.as_str(), "span": [run.selector_span.start, run.selector_span.end], "group": run.group,
            "declarations": run.declarations.iter().map(|p| json!({
                "name": p.name, "value": p.value.as_str(), "name_span": [p.name_span.start,p.name_span.end], "value_span": [p.value_span.start,p.value_span.end]
            })).collect::<Vec<_>>()
        })).collect::<Vec<_>>(),
        "definitions": program.variables().iter().map(|v| json!({"name":v.name,"value":v.value,"span":[v.span.start,v.span.end]})).collect::<Vec<_>>(),
        "uses": program.variable_uses().iter().map(|u| json!({"span":[u.span.start,u.span.end],"assignment":u.declaration})).collect::<Vec<_>>()
    })
}

#[test]
fn fifteen_authored_cases_select_the_new_entry_without_changing_old_admission() {
    let inputs = fixtures();
    assert_eq!(inputs.comparisons.len(), 15);
    for case in inputs.comparisons {
        let source = source(&case.body, false);
        let arena = Allocator::default();
        let block = block(&arena, &source);
        let old = lower(block, false);
        assert_eq!(old.is_ok(), case.old_accepted, "{}", case.id);
        match (lower(block, true), case.values, case.bindings) {
            (Ok(program), Some(values), Some(bindings)) => {
                let actual: Vec<_> = program
                    .runs()
                    .iter()
                    .flat_map(|r| &r.declarations)
                    .map(|p| p.value.as_str())
                    .collect();
                assert_eq!(actual, values, "{}", case.id);
                let assignments: Vec<_> = program
                    .variable_uses()
                    .iter()
                    .map(|u| u.declaration)
                    .collect();
                assert_eq!(assignments, bindings, "{}", case.id);
                if let Ok(old) = old {
                    assert_eq!(
                        snapshot(&old, &source),
                        snapshot(&program, &source),
                        "{}",
                        case.id
                    );
                }
            }
            (Err(error), None, None) => {
                let (kind, span) = refusal(error);
                assert_eq!(kind, "MissingVariable", "{}", case.id);
                let at = block.start()
                    + block
                        .source()
                        .match_indices("$tone")
                        .nth(case.missing_use.unwrap())
                        .unwrap()
                        .0 as u32;
                assert_eq!(span, Span::new(at, at + 5), "{}", case.id);
            }
            _ => panic!(
                "{}: native result did not match the whole authored case",
                case.id
            ),
        }
    }
}

#[test]
fn assignment_queries_keep_original_half_open_provenance_after_scope_exit() {
    // The index identifies the last executed assignment source, not the Sass
    // runtime variable cell. Inner updates can remain visible after rule exit.
    for case in fixtures().comparisons {
        let Some(bindings) = case.bindings else {
            continue;
        };
        let source = source(&case.body, false);
        let arena = Allocator::default();
        let block = block(&arena, &source);
        let program = lower(block, true).unwrap();
        assert_eq!(program.block().span(), block.span());
        assert!(core::ptr::eq(
            program.block().root_source(),
            source.as_str()
        ));
        assert_eq!(program.variable_uses().len(), bindings.len());
        for definition in program.variables() {
            assert!(block.contains_block_span(definition.span));
            assert_eq!(definition.span.slice(&source), definition.name);
            assert!(block.span_of(definition.value).is_some());
        }
        for (usage, assignment) in program.variable_uses().iter().zip(bindings) {
            let expected = program.variables().get(assignment).unwrap();
            assert!(block.contains_block_span(usage.span));
            assert!(block.contains_block_span(expected.span));
            assert_eq!(expected.span.slice(&source), expected.name);
            for offset in [usage.span.start, usage.span.end - 1] {
                let actual = program.definition_at(offset).unwrap();
                assert_eq!(actual.span, expected.span, "{}", case.id);
                assert_eq!(actual.value, expected.value, "{}", case.id);
            }
            assert!(program.definition_at(usage.span.end).is_none());
        }
        for run in program.runs() {
            assert!(block.contains_block_span(run.selector_span));
            for property in &run.declarations {
                assert!(block.contains_block_span(property.name_span));
                assert!(block.contains_block_span(property.value_span));
                let origin = program.value_origin(property.value_span).unwrap();
                assert!(block.contains_block_span(origin));
                assert_eq!(
                    origin.slice(&source),
                    property.value.as_str(),
                    "{}",
                    case.id
                );
            }
        }
    }
}

#[test]
fn thirteen_unprovided_flags_and_flow_constructs_refuse_the_whole_result() {
    let inputs = fixtures();
    assert_eq!(inputs.refusals.len(), 13);
    for case in inputs.refusals {
        let body = format!(".good{{color:red}} {}", case.body);
        let source = source(&body, false);
        let arena = Allocator::default();
        let block = block(&arena, &source);
        let (kind, span) = refusal(lower(block, true).unwrap_err());
        assert_eq!(kind, case.reason, "{}", case.id);
        let at = block.start() + block.source().find(&case.marker).unwrap() as u32;
        assert_eq!(
            span,
            Span::new(at, at + case.marker.len() as u32),
            "{}",
            case.id
        );
        assert!(lower(block, false).is_err(), "{}", case.id);
    }
}

#[test]
fn fifteen_original_refusals_and_the_original_positive_keep_their_default_owner() {
    let inputs = fixtures();
    assert_eq!(inputs.old_refusals.len(), 15);
    for suffix in inputs.old_refusals {
        let body = format!(".good{{color: red;}} {suffix}");
        let source = source(&body, false);
        let arena = Allocator::default();
        let block = block(&arena, &source);
        let old = lower(block, false).unwrap_err();
        let products = ScssProducts::read(block);
        assert_eq!(products.program().unwrap_err(), old, "{suffix}");
    }
    let arena = Allocator::default();
    let block = block(&arena, &inputs.old_positive);
    let old = lower(block, false).unwrap();
    let new = lower(block, true).unwrap();
    assert_eq!(
        snapshot(&old, &inputs.old_positive),
        snapshot(&new, &inputs.old_positive)
    );
}

#[test]
fn a_variable_only_nested_rule_keeps_both_parent_properties() {
    let edge = fixtures().edge;
    let source = source(&edge.body, false);
    let arena = Allocator::default();
    let block = block(&arena, &source);
    assert!(lower(block, false).is_err());
    let program = lower(block, true).unwrap();
    let properties: Vec<_> = program
        .runs()
        .iter()
        .flat_map(|r| &r.declarations)
        .map(|p| (p.name, p.value.as_str()))
        .collect();
    assert_eq!(
        properties,
        [("color", "red"), ("background", "blue")],
        "{}",
        edge.id
    );
    // Selector grouping and full mapped CSS are judged by the independent
    // Dart Sass oracle, rather than assumed from these property values.
}

// This exports full native CSS/maps for a separate, bounded Node oracle command.
// It spawns no process and grants no reference or performance credit by itself.
#[cfg(feature = "native-scoped-scss")]
#[test]
#[ignore = "requires the reviewed source-owned Actions producer and pinned Dart Sass reference"]
fn export_complete_css_and_maps_for_pinned_reference() {
    use vize_compiler_emitter::module::ScopeId;
    let inputs = fixtures();
    let mut bodies: Vec<_> = inputs
        .comparisons
        .iter()
        .filter(|c| c.values.is_some())
        .map(|c| (c.id.as_str(), c.body.as_str()))
        .collect();
    assert_eq!(bodies.len(), 12);
    bodies.push((&inputs.edge.id, &inputs.edge.body));
    let mut rows = Vec::new();
    for (id, body) in bodies {
        for scoped in [false, true] {
            for trim in [false, true] {
                let source = source(body, scoped);
                let arena = Allocator::default();
                let program = lower(block(&arena, &source), true).unwrap();
                let mut css = EmitDocument::new(true);
                if scoped {
                    css_rules::append_scoped(
                        &mut css,
                        &program,
                        ScopeId::new("data-v-oracle").unwrap(),
                        trim,
                    );
                } else {
                    css_rules::append(&mut css, &program);
                }
                let filename = format!("{id}-{scoped}-{trim}.vue");
                rows.push(json!({
                    "name":filename,"filename":filename,"source":source,"trim":trim,"stylesOnly":true,"scopedScss":true,
                    "css":css.as_str(),"cssMap":serde_json::from_str::<Value>(&css.source_map(&filename, &source)).unwrap()
                }));
            }
        }
    }
    assert_eq!(rows.len(), 52);
    let path = std::env::var_os("VIZE_SCSS_LOCAL_REFERENCE_OUTPUT").unwrap();
    std::fs::write(path, serde_json::to_vec(&rows).unwrap()).unwrap();
}
