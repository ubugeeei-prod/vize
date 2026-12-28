#![expect(clippy::string_slice, reason = "tests assert by panicking")]
use super::{VirtualTsOptions, generate_virtual_ts_with_offsets};
use vize_semantic::{Analyzer, AnalyzerOptions};

fn generate(script: &str, template: &str) -> String {
    let allocator = vize_carton::Allocator::new();
    let (root, errors) = vize_parser::parse(&allocator, template);
    assert!(errors.is_empty(), "template errors: {errors:?}");

    let mut analyzer = Analyzer::with_options(AnalyzerOptions::full());
    analyzer.analyze_script_setup(script);
    analyzer.analyze_template(&root);
    generate_virtual_ts_with_offsets(
        &analyzer.finish(),
        Some(script),
        Some(&root),
        0,
        0,
        &VirtualTsOptions::default(),
    )
    .code
    .to_string()
}

#[test]
fn dynamic_prop_names_do_not_become_static_component_contract_keys() {
    let script = concat!(
        "import Child from './Child.vue'\n",
        "const staticValue = 'fixed'\n",
        "const dynamicValue = 'runtime'\n",
        "const propName = 'staticProp'\n",
        "const eventName = 'save'\n",
        "const handler = () => {}\n",
    );
    let template = concat!(
        "<Child :static-prop=\"staticValue\" ",
        ":[propName]=\"dynamicValue\" ",
        "@save=\"handler\" @[eventName]=\"handler\" />",
    );
    let allocator = vize_carton::Allocator::new();
    let (root, errors) = vize_parser::parse(&allocator, template);
    assert!(errors.is_empty(), "template errors: {errors:?}");

    let mut analyzer = Analyzer::with_options(AnalyzerOptions::full());
    analyzer.analyze_script_setup(script);
    analyzer.analyze_template(&root);
    let summary = analyzer.finish();
    let usages = vize_semantic::facts::component_usage_list(&summary);
    let usage = &usages[0];
    assert!(!usage.props[0].name_is_dynamic);
    assert!(usage.props[1].name_is_dynamic);
    assert!(!usage.events[0].name_is_dynamic);
    assert!(usage.events[1].name_is_dynamic);

    let output = generate_virtual_ts_with_offsets(
        &summary,
        Some(script),
        Some(&root),
        0,
        0,
        &VirtualTsOptions::default(),
    );
    let prop_link = output
        .mapping
        .semantic_links()
        .iter()
        .find(|link| link.kind == super::VizeSemanticLinkKind::VueComponentPropNavigation)
        .expect("component prop navigation link");
    assert_eq!(&output.code[prop_link.source_range.clone()], "Child");
    assert_eq!(&output.code[prop_link.target_range.clone()], "staticProp");

    insta::assert_snapshot!(
        "dynamic_component_names_keep_runtime_keys_open",
        output.code
    );
}

#[test]
fn computed_component_event_names_never_become_static_listener_types() {
    let script = concat!(
        "import Child from './Child.vue'\n",
        "const Events = { UP: 'up' } as const\n",
        "const keys = Events\n",
        "const getKey = (name: string) => name\n",
        "const vnodeMounted = 'save'\n",
        "const enter = 'enter'\n",
        "let pressed = false\n",
    );
    for (index, (target, argument)) in [
        ("Child", "'ping'"),
        ("Child", r#"`${Events.UP}`"#),
        ("Child", "getKey(Events.UP)"),
        ("Child", "keys.UP"),
        ("Child", "(getKey(Events.UP))"),
        ("Child", "vnodeMounted"),
        ("button", "vnodeMounted"),
        ("Transition", "enter"),
    ]
    .into_iter()
    .enumerate()
    {
        let template = if target == "button" {
            format!(r#"<button @[{argument}]="pressed = true"></button>"#)
        } else {
            format!(r#"<{target} @[{argument}]="pressed = true" />"#)
        };
        let code = generate(script, &template);
        let allocator = oxc_allocator::Allocator::default();
        let parsed = oxc_parser::Parser::new(&allocator, &code, oxc_span::SourceType::ts()).parse();

        assert!(
            !parsed.panicked && parsed.diagnostics.is_empty(),
            "computed listener {argument} generated invalid TypeScript:\n{:?}\n{code}",
            parsed.diagnostics,
        );
        insta::assert_snapshot!(
            format!("computed_component_event_name_{index}_{target}"),
            code
        );
    }
}

#[test]
fn dynamic_model_is_a_contextual_computed_input_with_authored_ranges() {
    let source = r#"<Child v-model:[field]="  holder.雪" :other="other" />"#;
    let script = r#"import Child from './Child.vue'; const field = 'count' as const; const holder = { 雪: 'a' }; const other = 1;"#;
    let allocator = vize_carton::Allocator::new();
    let (root, errors) = vize_parser::parse(&allocator, source);
    assert!(errors.is_empty());
    let mut analyzer = Analyzer::with_options(AnalyzerOptions::full());
    analyzer.analyze_script_setup(script);
    analyzer.analyze_template(&root);
    let output = generate_virtual_ts_with_offsets(
        &analyzer.finish(),
        Some(script),
        Some(&root),
        0,
        0,
        &VirtualTsOptions::default(),
    );
    let field_uses = output
        .code
        .lines()
        .filter(|line| line.contains("[field]"))
        .map(str::trim)
        .collect::<Vec<_>>();
    assert_eq!(field_uses, ["[field]: holder.雪,"]);
    let key_start = source.find("v-model").unwrap();
    let value = "holder.雪";
    let value_start = source.find(value).unwrap();
    let name_start = source.find("field").unwrap();
    let spans: Vec<_> = output
        .mapping
        .spans()
        .iter()
        .flat_map(|mapping| &mapping.sub_spans)
        .collect();
    for (text, range) in [
        ("[", key_start..key_start + 1),
        ("field", name_start..name_start + "field".len()),
        (value, value_start..value_start + value.len()),
    ] {
        assert!(spans.iter().any(|span| span.src_range == range && &output.code[span.gen_range.clone()] == text), "{text}: {spans:?}");
    }
}

#[test]
fn dynamic_models_and_binds_keep_both_source_orders() {
    let script = "import Child from './Child.vue'; const field = 'count' as const; const count = 1; const text = 'x';";
    for (template, model_first) in [
        (r#"<Child v-model:[field]="count" :[field]="text" />"#, true),
        (
            r#"<Child :[field]="text" v-model:[field]="count" />"#,
            false,
        ),
    ] {
        let code = generate(script, template);
        let model = code.find("[field]: count,").unwrap();
        let bind = code.find("(field)]: text },").unwrap();
        assert_eq!(model < bind, model_first, "{code}");
    }
}
