#![expect(clippy::string_slice, reason = "tests assert by panicking")]
#![expect(clippy::disallowed_macros, reason = "fixtures use std strings")]
#![expect(clippy::disallowed_methods, reason = "fixtures use std strings")]
#![expect(clippy::disallowed_types, reason = "fixtures use std strings")]
use std::ops::Range;

use super::*;

fn generate(source: &str) -> GeneratedJsxFile {
    generate_jsx_virtual_ts(Path::new("Comp.tsx"), source, JsxLang::Tsx).unwrap()
}

#[test]
fn typed_slot_callback_opener_maps_to_its_actual_authored_ast_start() {
    for (callback, parameter_offset, parameter) in [
        (
            "(props: { value: string }) => props.value",
            1,
            "props: { value: string }",
        ),
        (
            "function(props: { value: string }) { return props.value; }",
            9,
            "props: { value: string }",
        ),
        (
            "({ value }: { value: string }) => value",
            1,
            "{ value }: { value: string }",
        ),
        ("props => props.value", 0, "props"),
    ] {
        let source =
            format!("// 日本語 😀\r\nconst view = <Host>{{{{ default: {callback} }}}}</Host>;");
        let generated = generate(&source);
        let opener = generated.code.find("\"default\", (").unwrap() + "\"default\", ".len();
        let map = crate::batch::source_map::SfcSourceMap::new(
            generated.mappings,
            vec![crate::batch::source_map::SfcBlockRange {
                start: 0,
                end: source.len() as u32,
                block_type: SfcBlockType::Script,
            }],
        );
        assert_eq!(
            map.get_original_position(opener as u32),
            Some((
                source.find(callback).unwrap() as u32,
                0,
                SfcBlockType::Script
            ))
        );
        let parameter_start = source.find(callback).unwrap() + parameter_offset;
        let reverse = map
            .get_virtual_offset(parameter_start as u32, SfcBlockType::Script)
            .unwrap() as usize;
        assert_eq!(
            &generated.code[reverse..reverse + parameter.len()],
            parameter
        );
    }
}

fn assert_generated_snapshot(name: &str, source: &str) {
    let generated = generate(source);
    insta::assert_snapshot!(format!("{name}_code"), generated.code.as_str());
    insta::assert_debug_snapshot!(
        format!("{name}_mappings"),
        mapping_summary(source, &generated)
    );
    insta::assert_debug_snapshot!(format!("{name}_diagnostics"), generated.diagnostics);
}

fn mapping_summary<'a>(
    source: &'a str,
    generated: &'a GeneratedJsxFile,
) -> Vec<MappingSummary<'a>> {
    generated
        .mappings
        .iter()
        .map(|mapping| MappingSummary {
            generated: &generated.code[mapping.gen_range.clone()],
            source: &source[mapping.src_range.clone()],
            gen_range: mapping.gen_range.clone(),
            src_range: mapping.src_range.clone(),
        })
        .collect()
}

#[expect(dead_code, reason = "read via Debug snapshots")]
#[derive(Debug)]
struct MappingSummary<'a> {
    generated: &'a str,
    source: &'a str,
    gen_range: Range<usize>,
    src_range: Range<usize>,
}

#[test]
fn typed_component_with_jsx_control_flow_directives_and_styles_is_exact() {
    let source = "import { computed, ref } from 'vue';\n\nconst Comp = (\n  { items, ok, tone, gap }: { items: Array<{ id: string; label: string }>; ok: boolean; tone: string; gap: number },\n  { emit, slots }: Ctx<{ select: [id: string] }, { footer: () => unknown }>,\n) => {\n  const selected = ref(items[0]?.id);\n  const activeItem = computed(() => items.find((item) => item.id === selected.value));\n  return (\n    <>\n      <ul class={tone} v-show={ok}>\n        {items.map((item, index) => (\n          <li key={item.id} onClick={() => emit('select', item.id)} data-index={index}>\n            {item.label}{selected.value === item.id ? <strong>Selected</strong> : <em>{index}</em>}\n          </li>\n        ))}\n      </ul>\n      <input v-model={selected.value} v-focus:lazy={tone} />\n      <footer>{activeItem.value?.label}{slots.footer()}</footer>\n      <style scoped>{`.row { gap: ${gap}px; }`}</style>\n    </>\n  );\n};\n";

    insta::with_settings!({ prepend_module_to_snapshot => false }, {
        assert_generated_snapshot("jsx_control_flow_styles", source);
    });
}

#[test]
fn multiple_roots_and_static_style_are_exact() {
    let source = "const First = (props: { msg: string }) => <section>{props.msg}</section>;\nconst Second = () => (\n  <>\n    <div class=\"box\" />\n    <style scoped>{`.box { color: red; }`}</style>\n  </>\n);\n";

    assert_generated_snapshot("multiple_roots_and_static_style", source);
}

#[test]
fn jsx_file_mode_is_exact() {
    let source =
        "export const Plain = ({ msg }) => <button onClick={() => save(msg)}>{msg}</button>;\n";
    let generated = generate_jsx_virtual_ts(Path::new("Plain.jsx"), source, JsxLang::Jsx).unwrap();

    insta::assert_snapshot!("jsx_file_mode_code", generated.code.as_str());
    insta::assert_debug_snapshot!(
        "jsx_file_mode_mappings",
        mapping_summary(source, &generated)
    );
    insta::assert_debug_snapshot!("jsx_file_mode_diagnostics", generated.diagnostics);
}

/// The rewritten render statement, i.e. the generated line that replaced the
/// authored JSX root. Asserting this exactly (rather than a substring) keeps the
/// emitted shape pinned, helper preamble aside.
fn rendered_statement(source: &str) -> String {
    let code = generate(source).code;
    code.lines()
        .find(|line| line.contains(JSX_EXPR_SINK) && !line.starts_with("declare function"))
        .unwrap_or_else(|| panic!("no rendered statement in:\n{code}"))
        .to_string()
}

/// A scoped slot binds its parameter pattern over the slot body. Re-emitting the
/// pattern through the ordinary directive walk made it a bare read of an
/// undeclared name and evaluated the body outside that scope (#4042).
#[test]
fn scoped_slot_object_binds_its_pattern_over_the_slot_body() {
    let source = "import Widget from \"./Widget.vue\";\nexport const view = <Widget fooBar=\"ok\">{{ default: (props: { item: string }) => props.item }}</Widget>;\n";

    assert_eq!(
        rendered_statement(source),
        "export const view = __vize_jsx_expr__(__vize_jsx_component__(Widget)({\"fooBar\": \"ok\"}), __vize_jsx_component_slot__(Widget, \"default\", (props: { item: string }) => __vize_jsx_expr__(props.item)));"
    );
}

#[test]
fn scoped_slot_render_prop_child_binds_its_pattern_over_the_slot_body() {
    let source = "import Widget from \"./Widget.vue\";\nexport const view = <Widget fooBar=\"ok\">{(props: { item: string }) => props.item}</Widget>;\n";

    assert_eq!(
        rendered_statement(source),
        "export const view = __vize_jsx_expr__(__vize_jsx_component__(Widget)({\"fooBar\": \"ok\"}), __vize_jsx_component_slot__(Widget, \"default\", (props: { item: string }) => __vize_jsx_expr__(props.item)));"
    );
}

#[test]
fn scoped_slot_destructured_pattern_and_named_slots_each_get_their_own_scope() {
    let source = "import Widget from \"./Widget.vue\";\nexport const view = <Widget fooBar=\"ok\">{{ default: ({ item }: { item: string }) => item, footer: (b: { n: number }) => b.n }}</Widget>;\n";

    assert_eq!(
        rendered_statement(source),
        "export const view = __vize_jsx_expr__(__vize_jsx_component__(Widget)({\"fooBar\": \"ok\"}), __vize_jsx_component_slot__(Widget, \"default\", ({ item }: { item: string }) => __vize_jsx_expr__(item)), __vize_jsx_component_slot__(Widget, \"footer\", (b: { n: number }) => __vize_jsx_expr__(b.n)));"
    );
}

/// A component rendered *inside* a slot body keeps its props contract, so an
/// invalid prop bound from the slot payload is still checked (#4042): before the
/// scope existed the payload read resolved to an error type and masked it.
#[test]
fn component_inside_a_scoped_slot_body_keeps_its_props_call() {
    let source = "import Widget from \"./Widget.vue\";\nimport Counter from \"./Counter.vue\";\nexport const view = <Widget fooBar=\"ok\">{{ default: (props: { item: string }) => <Counter count={props.item} /> }}</Widget>;\n";

    assert_eq!(
        rendered_statement(source),
        "export const view = __vize_jsx_expr__(__vize_jsx_component__(Widget)({\"fooBar\": \"ok\"}), __vize_jsx_component_slot__(Widget, \"default\", (props: { item: string }) => __vize_jsx_expr__(__vize_jsx_component__(Counter)({\"count\": props.item}))));"
    );
}

/// A scoped slot nested in a structural scope keeps both scopes: the `v-for`
/// aliases bind over the loop body and the slot pattern binds over the slot body
/// inside it.
#[test]
fn scoped_slot_inside_a_v_for_body_binds_both_scopes() {
    let source = "import Widget from \"./Widget.vue\";\nconst items: string[] = [];\nexport const view = <ul>{items.map((item) => <Widget fooBar={item}>{{ default: (props: { item: string }) => props.item }}</Widget>)}</ul>;\n";

    assert_eq!(
        rendered_statement(source),
        "export const view = __vize_jsx_expr__((items).map((item) => __vize_jsx_expr__(__vize_jsx_component__(Widget)({\"fooBar\": item}), __vize_jsx_component_slot__(Widget, \"default\", (props: { item: string }) => __vize_jsx_expr__(props.item)))));"
    );
}

/// Nested scoped slots each resolve *their own* host, so the inner slot's
/// parameter is typed from the inner component's `$slots`, not the outer one's.
#[test]
fn nested_scoped_slots_each_resolve_their_own_host() {
    let source = "import Widget from \"./Widget.vue\";\nimport Panel from \"./Panel.vue\";\nexport const view = <Widget fooBar=\"ok\">{{ default: (outer: { item: string }) => <Panel title={outer.item}>{{ default: (inner: { row: number }) => inner.row }}</Panel> }}</Widget>;\n";

    assert_eq!(
        rendered_statement(source),
        "export const view = __vize_jsx_expr__(__vize_jsx_component__(Widget)({\"fooBar\": \"ok\"}), __vize_jsx_component_slot__(Widget, \"default\", (outer: { item: string }) => __vize_jsx_expr__(__vize_jsx_component__(Panel)({\"title\": outer.item}), __vize_jsx_component_slot__(Panel, \"default\", (inner: { row: number }) => __vize_jsx_expr__(inner.row)))));"
    );
}

/// A slot with no binding pattern introduces no scope, so its body stays in the
/// enclosing sink exactly as before.
#[test]
fn non_scoped_slot_body_stays_in_the_enclosing_scope() {
    let source = "import Widget from \"./Widget.vue\";\nconst label = 1;\nexport const view = <Widget fooBar=\"ok\">{{ default: () => label }}</Widget>;\n";

    assert_eq!(
        rendered_statement(source),
        "export const view = __vize_jsx_expr__(__vize_jsx_component__(Widget)({\"fooBar\": \"ok\"}), label);"
    );
}

/// The scoped-slot pattern and every body expression stay mapped to their
/// authored ranges, so diagnostics land on the JSX the user wrote.
#[test]
fn scoped_slot_maps_its_pattern_and_body_to_authored_ranges() {
    let source = "import Widget from \"./Widget.vue\";\nexport const view = <Widget fooBar=\"ok\">{{ default: (props: { item: string }) => props.item }}</Widget>;\n";
    let generated = generate(source);

    let mapped: Vec<&str> = generated
        .mappings
        .iter()
        .map(|mapping| &source[mapping.src_range.clone()])
        .collect();
    assert_eq!(
        mapped,
        vec![
            // Verbatim prefix, then the component call: tag, prop value, whole
            // attribute, and the props object literal (mapped to the tag).
            "import Widget from \"./Widget.vue\";\nexport const view = ",
            "Widget",
            "\"ok\"",
            "fooBar=\"ok\"",
            "Widget",
            // The authored formal parameter and callback opener remain mapped;
            // the repeated host and slot-name scaffolding stays unmapped.
            "props: { item: string }",
            "(",
            "props.item",
            ";\n",
        ]
    );
}

/// The slot helper must be declared alongside the component helper, since a
/// scoped slot is only ever emitted under a component host.
#[test]
fn component_helper_declares_the_slot_payload_contract() {
    let helper = crate::virtual_ts::JSX_COMPONENT_HELPER;
    let declarations: Vec<&str> = helper
        .lines()
        .filter(|line| line.starts_with("declare function"))
        .collect();

    assert_eq!(
        declarations,
        vec![
            "declare function __vize_jsx_component_spread__<O>(value: O): $JsxSpreadProps<O>;",
            "declare function __vize_jsx_component__<C>(component: C): $JsxComponentCall<C>;",
            "declare function __vize_jsx_component_slot__<C, N extends string>(component: C, name: N, render: (payload: $JsxSlotPayload<C, N>) => unknown): any;",
        ]
    );
}

#[test]
fn semantic_component_tags_props_and_spreads_survive_plain_ts_lowering() {
    let source = "import Counter from './Counter.vue';\nconst Library = { Counter };\nconst count = 'wrong';\nconst bag = { enabled: true };\nexport const first = <Counter count={count} is-opened />;\nexport const second = <Library.Counter {...bag} label=\"hello\" />;\n";
    let generated = generate(source);

    assert_eq!(
        generated.code.as_str().strip_prefix(&format!(
            "declare function __vize_jsx_expr__(...args: unknown[]): any;\n{CTX_HELPER}{}",
            component::HELPER
        )),
        Some(concat!(
            "import Counter from './Counter.vue';\n",
            "const Library = { Counter };\n",
            "const count = 'wrong';\n",
            "const bag = { enabled: true };\n",
            "export const first = __vize_jsx_expr__(__vize_jsx_component__(Counter)({\"count\": count, \"isOpened\": true}));\n",
            "export const second = __vize_jsx_expr__(__vize_jsx_component__(Library.Counter)({...__vize_jsx_component_spread__(bag), \"label\": \"hello\"}));\n",
        ))
    );

    for authored in [
        "Counter",
        "count",
        "is-opened",
        "Library.Counter",
        "bag",
        "label",
    ] {
        assert!(
            generated.mappings.iter().any(|mapping| {
                &source[mapping.src_range.clone()] == authored
                    || mapping
                        .sub_spans
                        .iter()
                        .any(|span| &source[span.src_range.clone()] == authored)
            }),
            "missing authored mapping for {authored}:\n{}",
            generated.code
        );
    }
}

#[test]
fn intrinsic_bound_props_keep_tag_context_and_authored_expressions() {
    let source = r#"export const view = <p title={1} onClick={(event) => event.clientX} v-show={visible}><input disabled title="hint" /></p>;"#;
    let generated = super::generate_jsx_virtual_ts_with_native_props(
        Path::new("View.tsx"),
        source,
        JsxLang::Tsx,
        true,
    )
    .unwrap();
    assert!(generated.diagnostics.is_empty());
    assert_eq!(
        generated.code.as_str().strip_prefix(&format!(
            "declare function __vize_jsx_expr__(...args: unknown[]): any;\n{CTX_HELPER}"
        )),
        Some(concat!(
            r#"export const view = __vize_jsx_expr__((null as unknown as <M, T extends string, P extends string>(value: [M] extends [{ [K in T]: infer E }] ? P extends keyof E ? E[P] : unknown : unknown) => void)<
// @ts-ignore Older or absent Vue has no NativeElements.
import('vue').NativeElements, "p", "title"
>(1), "#,
            r#"(null as unknown as <M, T extends string, P extends string>(value: [M] extends [{ [K in T]: infer E }] ? P extends keyof E ? E[P] : unknown : unknown) => void)<
// @ts-ignore Older or absent Vue has no NativeElements.
import('vue').NativeElements, "p", "onClick"
>((event) => event.clientX), visible, "#,
            r#"(null as unknown as <M, T extends string, P extends string>(value: [M] extends [{ [K in T]: infer E }] ? P extends keyof E ? E[P] : unknown : unknown) => void)<
// @ts-ignore Older or absent Vue has no NativeElements.
import('vue').NativeElements, "input", "disabled"
>(true), (null as unknown as <M, T extends string, P extends string>(value: [M] extends [{ [K in T]: infer E }] ? P extends keyof E ? E[P] : unknown : unknown) => void)<
// @ts-ignore Older or absent Vue has no NativeElements.
import('vue').NativeElements, "input", "title"
>("hint"));"#,
        ))
    );
    let authored = source.find("{1}").unwrap() + 1;
    let projected = generated.code.find(">(1)").unwrap() + ">(".len();
    let mapped_numbers: Vec<_> = generated
        .mappings
        .iter()
        .filter(|mapping| mapping.src_range.start == authored)
        .map(|mapping| (mapping.src_range.clone(), mapping.gen_range.clone()))
        .collect();
    assert_eq!(
        mapped_numbers,
        vec![(authored..authored + 1, projected..projected + 1)]
    );
}

#[test]
fn intrinsic_bound_props_in_a_jsx_file_stay_javascript() {
    use sha2::Digest;
    let source = r#"export const view = <p title={1} onClick={(event) => event.clientX}><input disabled /></p>;"#;
    let generated = super::generate_jsx_virtual_ts_with_native_props(
        Path::new("View.jsx"),
        source,
        JsxLang::Jsx,
        true,
    )
    .unwrap();
    assert!(generated.diagnostics.is_empty());
    let hash = super::super::identity::encode_digest(sha2::Sha256::digest(b"View.jsx"));
    let table = format!("__vize_jsx_native_{hash}");
    let check = |target: &str| {
        format!(
            "__vize_jsx.__vize_jsx_native_prop__(/** @type {{{table}}} */ (__vize_jsx.__vize_jsx_native_table__()), {target})"
        )
    };
    let expected = format!(
        "export const view = __vize_jsx.__vize_jsx_expr__({}, {}, {});\n// @ts-ignore Older or absent Vue has no NativeElements.\n/** @import {{ NativeElements as {table} }} from 'vue' */\n",
        check(r#""p", "title", 1"#),
        check(r#""p", "onClick", (event) => event.clientX"#),
        check(r#""input", "disabled", true"#),
    );
    assert_eq!(generated.code.as_str(), expected);
}

#[test]
fn native_jsx_prop_projection_keeps_authored_suppression_line() {
    let source = "// @ts-expect-error\nexport const view = <p title={missing} />;";
    let generated = super::generate_jsx_virtual_ts_with_native_props(
        Path::new("Comp.tsx"),
        source,
        JsxLang::Tsx,
        true,
    )
    .unwrap();
    let expected = concat!(
        "(null as unknown as <M, T extends string, P extends string>(value: ",
        "[M] extends [{ [K in T]: infer E }] ? P extends keyof E ? E[P] : unknown : unknown) => void)<",
    );
    let projected = generated
        .code
        .lines()
        .skip_while(|line| *line != "// @ts-expect-error")
        .collect::<Vec<_>>();
    use sha2::Digest;
    let scope_hash = super::super::identity::encode_digest(sha2::Sha256::digest(b"Comp.tsx"));
    let statement = format!(
        "export const view = __vize_jsx_expr__({expected}__vize_jsx_native_{scope_hash}.Table, \"p\", \"title\">(missing));"
    );
    assert_eq!(projected, vec!["// @ts-expect-error", statement.as_str()]);
}

#[test]
fn intrinsic_static_boolean_attributes_accept_html_presence_spellings() {
    let source = r#"<><input disabled="" checked="checked" /><input disabled="DISABLED" title="" /><input disabled="invalid" /></>"#;
    let generated = super::generate_jsx_virtual_ts_with_native_props(
        Path::new("View.tsx"),
        source,
        JsxLang::Tsx,
        true,
    )
    .unwrap();
    assert!(generated.diagnostics.is_empty());
    assert_eq!(
        generated
            .code
            .matches("\"input\", \"disabled\"\n>(true)")
            .count(),
        2
    );
    assert_eq!(
        generated
            .code
            .matches("\"input\", \"checked\"\n>(true)")
            .count(),
        1
    );
    assert_eq!(
        generated
            .code
            .matches("\"input\", \"title\"\n>(\"\")")
            .count(),
        1
    );
    assert_eq!(
        generated
            .code
            .matches("\"input\", \"disabled\"\n>(\"invalid\")")
            .count(),
        1
    );
}

#[test]
fn intrinsic_contenteditable_accepts_empty_and_valueless_attributes() {
    let source =
        r#"<><div contenteditable /><div contenteditable="" /><div contenteditable="false" /></>"#;
    let generated = super::generate_jsx_virtual_ts_with_native_props(
        Path::new("View.tsx"),
        source,
        JsxLang::Tsx,
        true,
    )
    .unwrap();
    assert!(generated.diagnostics.is_empty());
    assert_eq!(
        generated
            .code
            .matches("\"div\", \"contenteditable\"\n>(true)")
            .count(),
        2
    );
    assert_eq!(
        generated
            .code
            .matches("\"div\", \"contenteditable\"\n>(\"false\")")
            .count(),
        1
    );
}
