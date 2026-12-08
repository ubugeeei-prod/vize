use crate::virtual_ts::{
    VirtualTsCheckOptions, VirtualTsGenerationOptions, VirtualTsOptions,
    generate_virtual_ts_with_offsets_and_checks,
};
use vize_croquis::{Analyzer, AnalyzerOptions};

fn check_tail_line(code: &str) -> &str {
    code.lines()
        .find(|line| line.as_bytes().starts_with(b"  type $ComponentCheckTail"))
        .expect("component prop helpers should declare a check tail")
}

fn type_declaration<'a>(code: &'a str, name: &str) -> Option<&'a str> {
    code.lines().find(|line| {
        line.strip_prefix("  type ")
            .and_then(|rest| rest.split(['<', '=']).next())
            .is_some_and(|declared| declared.trim_end() == name)
    })
}

fn generate_parent_usage(check_unknown_props: bool) -> vize_carton::String {
    let script = r#"import Child from './Child.vue'
"#;
    let template = r#"<Child title="ok" :gradient="false" disable />"#;
    generate_usage(script, template, check_unknown_props)
}

fn generate_usage(script: &str, template: &str, check_unknown_props: bool) -> vize_carton::String {
    let allocator = vize_carton::Allocator::new();
    let (root, _) = vize_armature::parse(&allocator, template);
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
        VirtualTsGenerationOptions {
            check_options: VirtualTsCheckOptions {
                check_unknown_props,
                ..Default::default()
            },
            ..Default::default()
        },
    )
    .code
}

#[test]
fn unknown_props_off_opens_generated_check_tail() {
    assert_eq!(
        check_tail_line(&generate_parent_usage(false)),
        "  type $ComponentCheckTail<C> = $IsGeneratedComponent<C> extends true ? $PublicComponentAttrs & Record<string, unknown> : Record<string, unknown>;",
    );
}

#[test]
fn unknown_props_on_keeps_native_fallthrough_tail() {
    let code = generate_parent_usage(true);
    assert_eq!(
        check_tail_line(&code),
        "  type $ComponentCheckTail<C> = $IsGeneratedComponent<C> extends true ? $PublicComponentAttrs & $ComponentGlobalHtmlAttrs & $AllowedFallthroughAttrs<C> : $PublicComponentAttrs & $ComponentGlobalHtmlAttrs;",
    );
    assert_eq!(type_declaration(&code, "$AttrCamel"), None);
    assert_eq!(type_declaration(&code, "$NativeAttrNames"), None);
    assert_eq!(type_declaration(&code, "$GlobalHtmlAttrs"), None);
}

#[test]
fn component_listener_inference_accepts_camelized_data_and_aria_attrs() {
    let code = generate_usage(
        "import Child from './Child.vue'",
        r#"<Child data-test="x" :aria-hidden="true" @close="() => {}" />"#,
        true,
    );
    assert_eq!(code.matches("\"dataTest\": \"x\"").count(), 2, "{code}");
    assert_eq!(code.matches("\"ariaHidden\": true").count(), 1, "{code}");
    // Listener inference instantiates the child's public constructor, not just
    // the usage's separate checker. Both spellings must inhabit that contract.
    assert_eq!(
        code.matches("[K in `data-${string}` | `data${Capitalize<string>}`]")
            .count(),
        2,
        "{code}"
    );
    assert_eq!(
        code.matches("[K in `aria-${string}` | `aria${Capitalize<string>}`]")
            .count(),
        1,
        "{code}"
    );
}

#[test]
fn listener_inference_maps_its_own_prop_keys_values_and_spreads() {
    let script = "import Child from './Child.vue'; const attrs = { hidden: true };";
    for spread in ["", "v-bind=\"attrs\" "] {
        let template = vize_carton::cstr!(
            "<!-- 日本語 -->\r\n<Child {spread}:hidden=\"'wrong'\" @close=\"() => {{}}\" />"
        );
        let allocator = vize_carton::Allocator::new();
        let (root, errors) = vize_armature::parse(&allocator, &template);
        assert!(errors.is_empty());
        let mut analyzer = Analyzer::with_options(AnalyzerOptions::full());
        analyzer.analyze_script_setup(script);
        analyzer.analyze_template(&root);
        let template_offset = 91;
        let output = generate_virtual_ts_with_offsets_and_checks(
            &analyzer.finish(),
            Some(script),
            Some(&root),
            17,
            template_offset,
            &VirtualTsOptions::default(),
            VirtualTsGenerationOptions::default(),
        );
        let inference = output
            .code
            .find("const __vize_emit_props_")
            .expect("the listener must instantiate the child's public input contract");
        let generated_key = inference
            + output
                .code
                .get(inference..)
                .unwrap()
                .find("\"hidden\"")
                .unwrap();
        let generated_value = inference
            + output
                .code
                .get(inference..)
                .unwrap()
                .find("'wrong'")
                .unwrap();
        let source_key = template_offset as usize + template.find(":hidden").unwrap() + 1;
        let source_value = template_offset as usize + template.find("'wrong'").unwrap();
        let row = output
            .mapping
            .rows()
            .find(|row| row.span.gen_range.start == generated_key)
            .expect("inference must map its own literal, not borrow the primary prop checker");
        assert_eq!(row.meta.features, super::ProjectionFeatures::DIAGNOSTICS);
        let row = row.span;
        for feature in [
            super::ProjectionFeatures::HOVER,
            super::ProjectionFeatures::COMPLETION,
            super::ProjectionFeatures::DEFINITION,
        ] {
            let target = output
                .mapping
                .to_generated_for(source_key, feature)
                .expect("the primary prop owner remains navigable");
            assert!(
                target < row.gen_range.start || target >= row.gen_range.end,
                "inference witnesses must not claim editor operations"
            );
        }
        assert_eq!(
            output
                .mapping
                .diagnostic_range_to_authored(generated_value, generated_value + 7),
            Some((source_value, source_value + 7))
        );
        for (generated, source) in [
            (generated_key..generated_key + 8, source_key..source_key + 6),
            (
                generated_key + 1..generated_key + 7,
                source_key..source_key + 6,
            ),
            (
                generated_value..generated_value + 7,
                source_value..source_value + 7,
            ),
        ] {
            assert!(
                row.sub_spans
                    .iter()
                    .any(|span| { span.gen_range == generated && span.src_range == source })
            );
        }
        if !spread.is_empty() {
            let literal_start =
                inference + output.code.get(inference..).unwrap().find("({\n").unwrap() + 1;
            let literal_end = literal_start
                + output
                    .code
                    .get(literal_start..)
                    .unwrap()
                    .find("});\n")
                    .unwrap()
                + 1;
            let tag_start = template_offset as usize + template.find("<Child").unwrap() + 1;
            let row = output
                .mapping
                .rows()
                .find(|row| row.span.gen_range == (literal_start..literal_end))
                .expect("the whole inference argument must own a diagnostic span");
            assert_eq!(row.meta.features, super::ProjectionFeatures::DIAGNOSTICS);
            assert_eq!(row.span.src_range, tag_start..tag_start + "Child".len());
            assert_eq!(
                output
                    .mapping
                    .diagnostic_range_to_authored(literal_start, literal_end),
                Some((tag_start, tag_start + "Child".len()))
            );
            for feature in [
                super::ProjectionFeatures::HOVER,
                super::ProjectionFeatures::COMPLETION,
                super::ProjectionFeatures::DEFINITION,
            ] {
                let target = output.mapping.to_generated_for(tag_start, feature).unwrap();
                assert!(target < row.span.gen_range.start || target >= row.span.gen_range.end);
            }
            let generated = inference
                + output
                    .code
                    .get(inference..)
                    .unwrap()
                    .find("...attrs")
                    .unwrap()
                + 3;
            let source = template_offset as usize + template.find("\"attrs\"").unwrap() + 1;
            assert!(output.mapping.spans().iter().any(|row| {
                row.sub_spans.iter().any(|span| {
                    span.gen_range == (generated..generated + 5)
                        && span.src_range == (source..source + 5)
                })
            }));
        }
    }
}

#[test]
fn abstract_component_constructor_extracts_its_actual_instance_props() {
    let code = generate_usage(
        "defineProps<{ is: abstract new (...args: any) => any }>()",
        r#"<component :is="is" foo="x" />"#,
        true,
    );
    assert_eq!(
        code.matches("type $PublicProps<C> = C extends abstract new (...args: any[]) => infer __I ? $IsAny<__I> extends true ? Record<string, unknown> : __I extends { $props: infer __P } ? __P : {}")
            .count(),
        1,
        "{code}"
    );
    // The mapped whole-props literal and the bound instance's inert copy.
    assert_eq!(code.matches("\"foo\": \"x\"").count(), 2, "{code}");
    assert_eq!(
        code.matches("$ComponentRawProps<typeof is>").count(),
        2,
        "{code}"
    );
}

#[test]
fn empty_options_component_does_not_infer_unowned_optional_raw_metadata() {
    let code = generate_usage("const Div = {}", "<Div />", false);
    // The navigation completion pattern must receive `{}`, not `unknown`,
    // even when this usage has no authored props to check.
    assert_eq!(
        code.matches(
            "C extends { readonly __vizeRawProps?: infer __P } ? unknown extends __P ? $PublicProps<C> : __P : $PublicProps<C>;"
        )
            .count(),
        1,
        "{code}"
    );
    assert_eq!(
        code.matches(
            "const { } = undefined as unknown as $ComponentNavigationProps<__Div_Props_0>;"
        )
        .count(),
        1,
        "{code}"
    );
    assert_eq!(
        code.matches("$ComponentRawProps<typeof Div>").count(),
        2,
        "{code}"
    );
}

/// `aria-*` is both a Vue-camelized declared prop candidate and an HTML
/// attribute. The whole-props value removes `undefined` so it retains
/// vue-tsc's `htmlAttributes: ['aria-*']` exact-optional behavior, while the
/// separately emitted per-prop check still validates the actual value.
#[test]
fn checked_component_props_camelize_aria_with_a_present_value_witness() {
    let code = generate_usage(
        "import Child from './Child.vue'; const label: string | undefined = undefined;",
        r#"<Child :aria-label="label" :data-test="label" />"#,
        true,
    );
    assert_eq!(
        code.matches("...__vizeComponentAriaPropEntries(\"aria-label\", \"ariaLabel\", label, (undefined as unknown as __Child_0_prop_aria_label))")
            .count(),
        1,
        "{code}"
    );
    assert_eq!(
        code.matches("function __vizeComponentAriaPropEntries")
            .count(),
        3,
        "the value witness must be emitted once per relevant SFC: {code}"
    );
    assert_eq!(
        code.matches("// @ts-ignore Named prop diagnostics are owned by the per-prop check.")
            .count(),
        1,
        "the whole-object ARIA witness must defer diagnostics once: {code}"
    );
    assert_eq!(
        code.matches("\"dataTest\": (undefined as unknown as { <__V extends () => unknown>(__v: __V): __V; <__V extends (...__a: never[]) => unknown>(__v: __V): [__V][__V extends unknown ? 0 : never]; <__V>(__v: __V): __V })(label)")
            .count(),
        1,
        "{code}"
    );
    assert_eq!(
        code.matches(
            "type __Child_0_prop_aria_label = $PropValue<__Child_Props_0, 'aria-label', $PropValueOr<__Child_ValueProps_0, 'ariaLabel', __Child_Component_0, 'aria-label'>>;"
        )
        .count(),
        1,
        "the raw declared key must resolve before the generated camel alias: {code}"
    );

    let camel = generate_usage(
        "import Child from './Child.vue'; const label = 'ok';",
        r#"<Child :ariaLabel="label" />"#,
        true,
    );
    assert_eq!(
        camel
            .matches("...__vizeComponentAriaPropEntries(\"aria-label\", \"ariaLabel\", label, (undefined as unknown as __Child_0_prop_ariaLabel))")
            .count(),
        1,
        "a camel-authored binding must retain the raw quoted-key witness: {camel}"
    );
    assert_eq!(
        camel
            .matches(
                "type __Child_0_prop_ariaLabel = $PropValue<__Child_Props_0, 'aria-label', $PropValueOr<__Child_ValueProps_0, 'ariaLabel', __Child_Component_0>>;"
            )
            .count(),
        1,
        "the camel-authored check must still read the required raw declaration first: {camel}"
    );

    let non_aria = generate_usage(
        "import Child from './Child.vue'; const label = 'ok';",
        r#"<Child :data-test="label" />"#,
        true,
    );
    assert_eq!(
        non_aria.matches("__vizeComponentAriaPropEntries").count(),
        0,
        "unrelated SFCs must not pay for the aria witness: {non_aria}"
    );
}
