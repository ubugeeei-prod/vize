use super::{
    analyze_options_api_script, generate_virtual_ts_with_offsets_legacy_vue2,
    generate_virtual_ts_with_offsets_options_api,
};

#[test]
fn test_options_api_setup_return_bindings_use_default_instance_type() {
    let script = r#"import { defineComponent, ref } from '@nuxtjs/composition-api'

export default defineComponent({
    setup() {
        const count = ref(0)
        const store = { ready: true }
        return { count, store }
    },
})
"#;
    let allocator = vize_carton::Allocator::new();
    let (root, _) = vize_parser::parse(
        &allocator,
        "<div>{{ count.toFixed(0) }} {{ store.ready }}</div>",
    );
    let mut analyzer =
        vize_semantic::Analyzer::with_options(vize_semantic::AnalyzerOptions::full())
            .with_options_api();
    analyzer.analyze_script_plain(script);
    analyzer.analyze_template(&root);
    let summary = analyzer.finish();
    let output = generate_virtual_ts_with_offsets_options_api(
        &summary,
        Some(script),
        Some(&root),
        0,
        0,
        &Default::default(),
    );

    assert!(
        !output.code.contains("type __R_count = typeof count;"),
        "Options API setup return must not reference setup() locals outside their scope:\n{}",
        output.code
    );
    assert!(
        output
            .code
            .contains("type __R_count = $OptionsSetupBinding<\"count\">;"),
        "setup return binding should be captured from the default component instance:\n{}",
        output.code
    );
    assert!(
        output
            .code
            .contains("type __R_store = $OptionsSetupBinding<\"store\">;"),
        "plain setup return binding should also be exposed through the instance:\n{}",
        output.code
    );
    assert!(
        output
            .code
            .contains("var count: __U<__R_count> = (void 0) as any;"),
        "setup ref return should be available as an auto-unwrapped template variable:\n{}",
        output.code
    );
}

#[test]
fn test_options_api_props_object_with_spread_defers_to_setup_scope() {
    let script = r#"import { defineComponent } from 'vue'

const sharedProps = {
    meta: { type: Object, required: true as const },
}
function useFakeStore() {
    return { cached: (s: string, _b: boolean) => s }
}
export default defineComponent({
    props: { ...sharedProps },
    setup() {
        const store = useFakeStore()
        return { store }
    },
    data() {
        return { missing: false }
    },
    computed: {
        url() {
            return this.store.cached('x', false)
        },
    },
    methods: {
        onError(_a: unknown) {
            this.missing = true
        },
    },
})
"#;
    let summary = analyze_options_api_script(script);
    let output = generate_virtual_ts_with_offsets_options_api(
        &summary,
        Some(script),
        None,
        0,
        0,
        &Default::default(),
    );

    assert!(
        !output
            .code
            .contains("export type Props = __RuntimePropShape<{ ...sharedProps }>;"),
        "object spread must not be emitted as invalid type-literal syntax:\n{}",
        output.code
    );
    assert!(
        output
            .code
            .contains("const __vize_options_props = ({ ...sharedProps } as const);"),
        "spread props must be kept in setup scope where sharedProps resolves:\n{}",
        output.code
    );
    assert!(
        output.code.contains(
            "export type Props = $OptionsPropShape<Awaited<ReturnType<typeof __setup>>[\"__vize_options_props\"]>;"
        ),
        "Props should be derived from the setup-scoped runtime props artifact:\n{}",
        output.code
    );
    // The typed instance bridge is Vue 2 only, where nothing else types `this`.
    let legacy = generate_virtual_ts_with_offsets_legacy_vue2(
        &summary,
        Some(script),
        None,
        0,
        0,
        &Default::default(),
    );
    assert!(
        legacy.code.contains("    store: any;"),
        "Options API `this` bridge should include setup() return bindings:\n{}",
        legacy.code
    );
}

#[test]
fn test_options_api_props_identifier_preserves_required_literals_in_setup_scope() {
    let script = r#"import { defineComponent, type PropType } from 'vue'

const componentProps = {
    items: {
        type: Array as PropType<Array<{ id: string }>>,
        required: true,
    },
}

export default defineComponent({
    props: componentProps,
    setup(props) {
        props.items.findIndex((item) => item.id)
        return {}
    },
})
"#;
    let summary = analyze_options_api_script(script);
    let output = generate_virtual_ts_with_offsets_options_api(
        &summary,
        Some(script),
        None,
        0,
        0,
        &Default::default(),
    );

    assert!(
        output.code.contains("const componentProps = {"),
        "local props object should remain in setup scope:\n{}",
        output.code
    );
    assert!(
        output.code.contains("} as const"),
        "local props object should preserve `required: true` as a literal:\n{}",
        output.code
    );
    assert!(
        output
            .code
            .contains("const __vize_options_props = (componentProps);"),
        "identifier props should be captured as a setup-scoped runtime value:\n{}",
        output.code
    );
    assert!(
        output.code.contains(
            "export type Props = $OptionsPropShape<Awaited<ReturnType<typeof __setup>>[\"__vize_options_props\"]>;"
        ),
        "Props should be derived from the setup-scoped identifier props artifact:\n{}",
        output.code
    );
}

#[test]
fn test_options_api_props_with_type_cast_defers_to_setup_scope() {
    let script = r#"import { defineComponent } from 'vue'
import type { PropType } from 'vue'

type BreadcrumbsItem = { label: string }
type SelectedExamSubject = { id: string } | null

export default defineComponent({
    props: {
        breadcrumbs: {
            type: Array as PropType<BreadcrumbsItem[]>,
            required: true,
        },
        selectedExamSubject: {
            type: Object as PropType<SelectedExamSubject>,
            required: true,
        },
    },
})
"#;
    let summary = analyze_options_api_script(script);
    let output = generate_virtual_ts_with_offsets_options_api(
        &summary,
        Some(script),
        None,
        0,
        0,
        &Default::default(),
    );

    assert!(
        !output
            .code
            .contains("export type Props = __RuntimePropShape<{"),
        "type-cast props must not be emitted directly in type position:\n{}",
        output.code
    );
    assert!(
        output
            .code
            .contains("const __vize_options_props = ({\n        breadcrumbs:"),
        "type-cast props should stay in setup scope as a value:\n{}",
        output.code
    );
    assert!(
        output.code.contains(
            "export type Props = $OptionsPropShape<Awaited<ReturnType<typeof __setup>>[\"__vize_options_props\"]>;"
        ),
        "Props should be derived from the setup-scoped runtime props artifact:\n{}",
        output.code
    );
}

#[test]
fn test_options_api_spread_only_helpers_do_not_emit_unused_this_bridge() {
    let script = r#"import { defineComponent } from 'vue'
import { mapState } from 'pinia'

function useFakeStore() {
    return {
        items: [] as string[],
        ready: true,
    }
}

export default defineComponent({
    computed: {
        ...mapState(useFakeStore, ['items', 'ready']),
    },
})
"#;
    let summary = analyze_options_api_script(script);
    let output = generate_virtual_ts_with_offsets_legacy_vue2(
        &summary,
        Some(script),
        None,
        0,
        0,
        &Default::default(),
    );

    assert!(
        !output.code.contains("Options API typed instance bridge"),
        "spread-only helpers should not emit an unused $This bridge:\n{}",
        output.code
    );
    assert!(
        !output.code.contains("$This"),
        "spread-only helpers should not surface generated unused type aliases:\n{}",
        output.code
    );
}

#[test]
fn test_options_api_virtual_ts_emits_typed_shape_for_pinia_spread_helpers() {
    let script = r#"import { defineComponent } from 'vue'
import { mapState, mapActions } from 'pinia'

function useFakeStore() {
    return {
        ready: false,
        items: [] as Array<{ id: number; label: string }>,
        setReady(_v: boolean) {},
    }
}

export default defineComponent({
    computed: {
        ...mapState(useFakeStore, ['items', 'ready']),
        localComputed() { return 1 },
    },
    methods: {
        ...mapActions(useFakeStore, ['setReady']),
    },
})
"#;
    let summary = analyze_options_api_script(script);
    // Spread helper shapes only reach the type checker through the Vue 2 bridge.
    let output = generate_virtual_ts_with_offsets_legacy_vue2(
        &summary,
        Some(script),
        None,
        0,
        0,
        &Default::default(),
    );

    assert!(
        output
            .code
            .contains("[K in 'items' | 'ready']: ReturnType<typeof useFakeStore>[K]"),
        "expected precise mapped type for mapState spread keys:\n{}",
        output.code
    );
    assert!(
        output
            .code
            .contains("[K in 'setReady']: ReturnType<typeof useFakeStore>[K]"),
        "expected precise mapped type for mapActions spread keys:\n{}",
        output.code
    );
}

#[test]
fn options_api_unreferenced_setup_return_keys_have_no_lexical_anchor() {
    let fixture = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/differential/typechecker/options-setup-anchor-15125/Clean.vue.txt"
    ));
    let descriptor = vize_compiler_sfc::parse_sfc(fixture, Default::default()).unwrap();
    let script = descriptor.script.as_ref().unwrap().content.as_ref();
    let template = descriptor.template.as_ref().unwrap().content.as_ref();
    let allocator = vize_carton::Allocator::new();
    let (root, errors) = vize_parser::parse(&allocator, template);
    assert_eq!(errors.len(), 0);
    let mut analyzer =
        vize_semantic::Analyzer::with_options(vize_semantic::AnalyzerOptions::full())
            .with_options_api();
    analyzer.analyze_script_plain(script);
    analyzer.analyze_template(&root);
    let summary = analyzer.finish();
    let output = generate_virtual_ts_with_offsets_options_api(
        &summary,
        Some(script),
        Some(&root),
        0,
        0,
        &Default::default(),
    );
    let anchor = output
        .code
        .lines()
        .skip_while(|line| *line != "  // Reference setup bindings (used in template/CSS v-bind)")
        .nth(1);
    assert_eq!(
        anchor,
        Some(
            "  void classes; void (null as unknown as keyof typeof computed); void (null as unknown as keyof typeof defineComponent); void (null as unknown as keyof typeof ref);"
        )
    );
}

#[test]
fn options_api_type_only_template_name_anchors_only_its_emitted_shadow() {
    use crate::virtual_ts::{
        VirtualTsCheckOptions, VirtualTsGenerationOptions,
        generate_virtual_ts_with_offsets_and_checks,
    };

    let fixture = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/differential/typechecker/options-setup-anchor-type-only/Broken.vue.txt"
    ));
    let descriptor = vize_compiler_sfc::parse_sfc(fixture, Default::default()).unwrap();
    let script = descriptor.script.as_ref().unwrap().content.as_ref();
    let template = descriptor.template.as_ref().unwrap().content.as_ref();
    let allocator = vize_carton::Allocator::new();
    let (root, errors) = vize_parser::parse(&allocator, template);
    assert_eq!(errors.len(), 0);
    let mut analyzer =
        vize_semantic::Analyzer::with_options(vize_semantic::AnalyzerOptions::full())
            .with_options_api();
    analyzer.analyze_script_plain(script);
    analyzer.analyze_template(&root);
    let summary = analyzer.finish();
    for check_template_bindings in [true, false] {
        let output = generate_virtual_ts_with_offsets_and_checks(
            &summary,
            Some(script),
            Some(&root),
            0,
            0,
            &Default::default(),
            VirtualTsGenerationOptions {
                options_api: true,
                preserve_authored_component: true,
                preserve_unused_diagnostics: true,
                check_options: VirtualTsCheckOptions {
                    check_template_bindings,
                    ..Default::default()
                },
                ..Default::default()
            },
        );
        let anchors: Vec<_> = output
            .code
            .lines()
            .filter(|line| line.trim_start().starts_with("void Size;"))
            .collect();
        assert_eq!(
            anchors,
            if check_template_bindings {
                vec!["  void Size;"]
            } else {
                vec![]
            }
        );
        let shadows: Vec<_> = output
            .code
            .lines()
            .filter(|line| line.trim_start().starts_with("var Size:"))
            .collect();
        assert_eq!(
            shadows,
            if check_template_bindings {
                vec!["    var Size: __U<__R_Size> = (void 0) as any;"]
            } else {
                vec![]
            }
        );
        let unused_anchors: Vec<_> = output
            .code
            .lines()
            .flat_map(|line| line.trim().split_inclusive(';'))
            .filter(|statement| statement.trim() == "void unused;")
            .collect();
        assert_eq!(unused_anchors, Vec::<&str>::new());
    }
}
