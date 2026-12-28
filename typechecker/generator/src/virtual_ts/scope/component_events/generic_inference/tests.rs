//! A guarded emit-props inference call stays out of the template's control
//! flow and restates the whole guard inside its own arrow.
use crate::virtual_ts::{
    VirtualTsGenerationOptions, VirtualTsOptions, generate_virtual_ts_with_offsets_and_checks,
};
use vize_semantic::{Analyzer, AnalyzerOptions};

const SCRIPT: &str = r#"import Child from './Child.vue'
import Host from './Host.vue'
const rows = [{ ready: true, children: ['text'] }]
const enabled = true
const value = 'text'
const onSave = (value: number) => value
const save = (row: unknown, value: unknown) => value
"#;

fn generate_output(script: &str, template: &str) -> crate::virtual_ts::VirtualTsOutput {
    let allocator = vize_carton::Allocator::new();
    let (root, errors) = vize_parser::parse(&allocator, template);
    assert!(errors.is_empty(), "{errors:?}");
    let mut analyzer = Analyzer::with_options(AnalyzerOptions::full());
    analyzer.analyze_script_setup(script);
    analyzer.analyze_template(&root);
    let summary = analyzer.finish();
    generate_virtual_ts_with_offsets_and_checks(
        &summary,
        Some(script),
        Some(&root),
        0,
        0,
        &VirtualTsOptions::default(),
        VirtualTsGenerationOptions::default(),
    )
}

fn generate(template: &str) -> vize_carton::String {
    generate_output(SCRIPT, template).code
}

#[test]
fn a_guarded_inference_call_is_not_an_immediately_invoked_arrow() {
    let code = generate(r#"<Child v-if="enabled" :value="value" @save="onSave" />"#);
    assert_eq!(
        code.matches("const __vize_emit_props_0 = (void 0, () => {\n")
            .count(),
        1,
        "{code}"
    );
    assert_eq!(code.matches(" = (() => {").count(), 0, "{code}");
    assert_eq!(code.matches("if ((enabled)) return ").count(), 1, "{code}");
    assert_eq!(
        code.matches("  return undefined as never;\n").count(),
        1,
        "{code}"
    );
}

#[test]
fn a_listener_block_prefix_is_restated_inside_the_arrow() {
    let code = generate(
        r#"<template v-for="row in rows"><Host v-if="row.ready"><template #content><template v-for="child in row.children"><Child v-if="enabled" :value="child" @save="() => save(row, value)" /></template></template></Host></template>"#,
    );
    // The open block enforces the v-for alias term, a strict prefix of the
    // usage guard. The inlined call used to test only the remaining term.
    let block = code
        .find("// @ts-ignore Listener branch guard; authored v-if checks own diagnostics.\n")
        .unwrap_or_else(|| panic!("{code}"));
    let after_block = code.get(block..).unwrap_or_default();
    assert_eq!(
        after_block.lines().nth(1).map(str::trim_start),
        Some("if ((row.ready)) {"),
        "{code}"
    );
    let arrow = after_block
        .find("const __vize_emit_props_0 = (void 0, () => {\n")
        .unwrap_or_else(|| panic!("{code}"));
    let mut body = after_block.get(arrow..).unwrap_or_default().lines();
    assert_eq!(
        body.nth(1).map(str::trim_start),
        Some("// @ts-ignore Inference-only guard; authored binding checks own diagnostics."),
        "{code}"
    );
    assert_eq!(
        body.next()
            .map(str::trim_start)
            .and_then(|guard| guard.split_once(" return "))
            .map(|(condition, _)| condition),
        Some("if ((row.ready) && (enabled))"),
        "{code}"
    );
}

fn emit_props_declarations(code: &str) -> usize {
    code.matches("const __vize_emit_props_").count()
}

/// A callback reading a stable alias is checked in its branch guard block.
/// The first listener used to declare the usage's emit props there, so every
/// later sibling outside the block read an undeclared name (TS2304/TS2552 on
/// an unmapped line) and lost its inferred payload.
#[test]
fn a_sibling_after_a_listener_block_declares_its_own_emit_props() {
    for template in [
        // `v-for` alias.
        r#"<template v-for="row in rows"><Child v-if="row.ready" :value="value" @save="(v) => save(row, v)" @close="onSave($event)" /></template>"#,
        // `v-slot` parameter.
        r#"<Host><template #content="{ item }"><Child v-if="item.ready" :value="value" @save="(v) => save(item, v)" @close="onSave($event)" /></template></Host>"#,
        // A slot inside a `v-for`, as n8n's InstanceAiMcpConnectCard.
        r#"<Host v-for="row in rows" :value="value"><template #content><Child v-if="row.ready" :value="value" @save="(v) => save(row, v)" @close="onSave($event)" @open="() => onSave(1)" /></template></Host>"#,
    ] {
        let code = generate(template);
        crate::virtual_ts::generated_reference_scope_tests::assert_generated_references_in_scope(
            &code,
        );
        assert_eq!(emit_props_declarations(&code), 2, "{template}\n{code}");
    }
}

#[test]
fn listeners_sharing_a_visible_declaration_do_not_redeclare_it() {
    for template in [
        // Declared at the listeners' own level, then read inside the block.
        r#"<template v-for="row in rows"><Child v-if="row.ready" :value="value" @close="onSave($event)" @save="(v) => save(row, v)" /></template>"#,
        // Two callbacks folded into one block.
        r#"<template v-for="row in rows"><Child v-if="row.ready" :value="value" @save="(v) => save(row, v)" @close="(v) => save(row, v)" /></template>"#,
    ] {
        let code = generate(template);
        crate::virtual_ts::generated_reference_scope_tests::assert_generated_references_in_scope(
            &code,
        );
        assert_eq!(emit_props_declarations(&code), 1, "{template}\n{code}");
    }
}

fn inference_value(code: &str) -> &str {
    let (_, call) = code
        .split_once("const __vize_emit_props_0 = ")
        .expect("listener inference call");
    let (props, _) = call.split_once("\n  });").expect("end of listener props");
    props
        .lines()
        .map(str::trim)
        .find_map(|line| line.strip_prefix(r#""value": "#))
        .expect("value prop")
}

#[test]
fn sequence_values_in_listener_inference_stay_single_expressions() {
    let template = "<!-- 日本語 -->\r\n<Child :value=\"void 0, value\" @save=\"onSave\" />";
    let output = generate_output(SCRIPT, template);
    let expression = "void 0, value";
    let key = output.code.find("const __vize_emit_props_").unwrap();
    let generated = key + output.code.get(key..).unwrap().find(expression).unwrap();
    let source = template.find(expression).unwrap();
    let mapped_value = generated..generated + expression.len();
    assert_eq!(inference_value(&output.code), "(void 0, value),");
    assert_eq!(output.code.as_bytes().get(generated - 1), Some(&b'('));
    assert_eq!(output.code.as_bytes().get(mapped_value.end), Some(&b')'));
    let row = output
        .mapping
        .rows()
        .find(|row| {
            row.span.sub_spans.iter().any(|span| {
                span.gen_range == mapped_value
                    && span.src_range == (source..source + expression.len())
            })
        })
        .expect("only authored expression bytes belong to the inference value map");
    assert_eq!(
        row.meta.features,
        crate::virtual_ts::ProjectionFeatures::DIAGNOSTICS
    );
    assert_eq!(
        output
            .mapping
            .diagnostic_range_to_authored(generated + 8, mapped_value.end),
        Some((source + 8, source + expression.len()))
    );
    let spread =
        generate(r#"<Child v-bind="{ other: 1 }" :value="void 0, value" @save="onSave" />"#);
    assert_eq!(inference_value(&spread), "(void 0, value),");
    let static_value = generate(r#"<Child value="hello, world" @save="onSave" />"#);
    assert_eq!(inference_value(&static_value), r#""hello, world","#);
    let commented = generate(r#"<Child :value="void 0, /* note */ value" @save="onSave" />"#);
    assert_eq!(inference_value(&commented), "(void 0,   value),");
    for expression in ["(void 0, value)", "String(value, value)", "value"] {
        let template = vize_carton::cstr!("<Child :value=\"{expression}\" @save=\"onSave\" />");
        let code = generate(&template);
        assert_eq!(
            inference_value(&code),
            vize_carton::cstr!("{expression},").as_str()
        );
    }
}

#[test]
fn bound_instance_inference_groups_sequences_too() {
    let script = "const Local = {} as (new () => {}) & (new <T>(props: { value:T }) => { $props: { value:T; onSave?: (value:T) => void } }); const label = 'text';";
    let code = generate_output(
        script,
        r#"<Local :value="void 0, label" @save="item => item.toUpperCase()" />"#,
    )
    .code;
    let line = code
        .lines()
        .find(|line| line.contains("const __vize_emit_instance_"))
        .unwrap_or_else(|| panic!("{code}"));
    assert_eq!(
        line.trim(),
        r#"const __vize_emit_instance_0 = new (undefined as unknown as (__vize_emit_bound_0 extends true ? typeof Local : any))({ "value": (void 0, label), });"#
    );
}
