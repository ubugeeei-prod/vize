use super::{
    VirtualTsCheckOptions, VirtualTsGenerationOptions, VirtualTsOptions,
    generate_virtual_ts_with_offsets_and_checks,
};
use vize_semantic::{Analyzer, AnalyzerOptions};

#[test]
fn listener_key_helper_is_declared_only_for_checked_event_names() {
    for (template, check_unknown_events, expected) in [
        (r#"<Child @click="() => {}" />"#, false, (0, 0, 0)),
        (r#"<Child @click="() => {}" />"#, true, (1, 1, 1)),
        (r#"<Child @vue:mounted="() => {}" />"#, true, (0, 0, 0)),
        (r#"<Child @[name]="() => {}" />"#, true, (0, 0, 0)),
    ] {
        let script = "import Child from './Child.vue'; const name = 'click';";
        let allocator = vize_carton::Allocator::new();
        let (root, errors) = vize_parser::parse(&allocator, template);
        assert!(errors.is_empty());
        let mut analyzer = Analyzer::with_options(AnalyzerOptions::full());
        analyzer.analyze_script_setup(script);
        analyzer.analyze_template(&root);
        let code = generate_virtual_ts_with_offsets_and_checks(
            &analyzer.finish(),
            Some(script),
            Some(&root),
            0,
            0,
            &VirtualTsOptions::default(),
            VirtualTsGenerationOptions {
                check_options: VirtualTsCheckOptions {
                    check_unknown_events,
                    ..Default::default()
                },
                ..Default::default()
            },
        )
        .code;
        assert_parseable(&code);
        assert_eq!(
            (
                code.matches("type $ComponentListenerKeys<").count(),
                code.matches("type $CheckedListenerKeys<").count(),
                code.matches(": $CheckedListenerKeys<$ComponentListenerKeys<typeof")
                    .count(),
            ),
            expected,
            "{template}, checkUnknownEvents={check_unknown_events}",
        );
    }
}

fn generate_unchecked_emit_handler(script: &str, template: &str) -> vize_carton::String {
    let allocator = vize_carton::Allocator::new();
    let (root, _) = vize_parser::parse(&allocator, template);
    let mut analyzer = Analyzer::with_options(AnalyzerOptions::full());
    analyzer.analyze_script_setup(script);
    analyzer.analyze_template(&root);

    generate_virtual_ts_with_offsets_and_checks(
        &analyzer.finish(),
        Some(script),
        Some(&root),
        0,
        0,
        &VirtualTsOptions::default(),
        VirtualTsGenerationOptions {
            check_options: VirtualTsCheckOptions {
                check_props: false,
                check_template_bindings: true,
                check_emits: false,
                ..Default::default()
            },
            ..Default::default()
        },
    )
    .code
}

fn assert_parseable(code: &str) {
    let allocator = oxc_allocator::Allocator::default();
    let parsed = oxc_parser::Parser::new(&allocator, code, oxc_span::SourceType::ts()).parse();
    assert!(
        !parsed.panicked && parsed.diagnostics.is_empty(),
        "event handlers must generate parseable TypeScript: {:#?}\n{code}",
        parsed.diagnostics
    );
}

#[test]
fn asi_separated_statement_event_handler_uses_handler_scope() {
    let script = r#"const emit = defineEmits<{
  create: []
  close: []
}>()
"#;
    let template = r#"<Child @create="
  emit('create')
  emit('close')
" />"#;
    let code = generate_unchecked_emit_handler(script, template);

    assert!(
        code.contains("// @create handler"),
        "ASI-separated handlers should get an event handler scope:\n{code}"
    );
    assert!(
        code.contains("emit('create')\n  emit('close')"),
        "both authored statements should be preserved:\n{code}"
    );
    assert!(
        !code.contains("void (\n  emit('create')"),
        "ASI-separated statements must not be parenthesized as one expression:\n{code}"
    );
    assert!(
        code.contains("void (() => {") && !code.contains("_listener"),
        "disabled emit checks should keep the handler without checking its payload:\n{code}"
    );
    assert_parseable(&code);
}

#[test]
fn disabled_emit_checks_preserve_expression_shaped_handlers() {
    let code = generate_unchecked_emit_handler(
        "function handler() {}",
        r#"<button
  @click="handler"
  @focus="function () {}"
/>"#,
    );

    assert!(
        code.contains("void (handler);  // handler expression (emit checks disabled)")
            && code
                .contains("void (function () {});  // handler expression (emit checks disabled)"),
        "expression-shaped handlers should remain expressions when emit checks are disabled:\n{code}"
    );
    assert!(
        !code.contains("handler($event)") && !code.contains("_listener"),
        "disabling emit checks must not invoke or assign the handler:\n{code}"
    );
    assert_parseable(&code);
}

#[test]
fn terminal_line_comments_leave_generated_handler_delimiters_outside_the_value() {
    use super::mapping::map_generated_range_to_source;
    let script = "import Child from './Child.vue'; const handle = () => 1; const state = { label: 'ready' };";
    for (tag, handler) in [
        ("Child @save", "handle // comment"),
        ("Child @save", "value => state.label // 雪"),
        ("Child @save", "handle($event) // inline"),
        ("button @click", "handle // comment"),
        ("button @click", "() => state.label // comment"),
        ("button @click", "() => { state.label } // comment"),
        ("button @click", "() => '// literal'"),
        ("button @click", "() => `// template literal`"),
        ("button @click", r"() => /https?:\/\//.test('https://')"),
        ("button @click", "handle /* block comment */"),
        ("button @click", "function () {} // anonymous"),
        ("button @click", "({ a: 1 }) // object expression"),
        ("button @click", "handle // already terminated\r\n"),
        ("button @click", "handle // CR\r"),
        ("button @click", "handle // separator\u{2028}"),
        (
            "button @click",
            r"() => /https?:\/\//.test('https://') // regex then comment",
        ),
    ] {
        let template = if tag.starts_with("button ") {
            vize_carton::cstr!("<{tag}=\"{handler}\"></button>")
        } else {
            vize_carton::cstr!("<{tag}=\"{handler}\" />")
        };
        let allocator = vize_carton::Allocator::new();
        let (root, errors) = vize_parser::parse(&allocator, &template);
        assert!(errors.is_empty(), "{template}: {errors:?}");
        let mut analyzer = Analyzer::with_options(AnalyzerOptions::full());
        analyzer.analyze_script_setup(script);
        analyzer.analyze_template(&root);
        let output = super::generate_virtual_ts(&analyzer.finish(), Some(script), Some(&root), 0);
        assert_parseable(&output.code);
        let primary = output.code.find("handler ->").expect("event primary");
        let generated = output
            .code
            .get(..primary)
            .unwrap()
            .rfind(handler)
            .expect("authored handler text");
        let authored = template.find(handler).unwrap();
        assert_eq!(
            map_generated_range_to_source(
                output.mapping.spans(),
                generated,
                generated + handler.len()
            ),
            Some((authored, authored + handler.len())),
            "{template}: {}",
            output.code,
        );
        assert_parseable(&generate_unchecked_emit_handler(script, &template));
    }
}
