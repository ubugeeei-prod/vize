#![expect(clippy::disallowed_macros, reason = "fixtures use std strings")]
use super::generate_virtual_ts_with_offsets_options_api;

#[test]
fn options_api_setup_return_spread_exposes_template_references() {
    let script = r#"import { defineComponent, toRefs } from '@nuxtjs/composition-api'

function useAiSupportForm() {
    return {
        formInput: {
            aiSupportTitle: '',
            aiSupportType: '',
            aiSupportTagName: '',
        },
    }
}

export default defineComponent({
    setup() {
        const { formInput } = useAiSupportForm()
        return {
            ...toRefs(formInput),
        }
    },
})
"#;
    let allocator = vize_carton::Allocator::new();
    let (root, _) = vize_parser::parse(
        &allocator,
        "<div>{{ aiSupportTitle }} {{ aiSupportType }} {{ aiSupportTagName }}</div>",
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

    for name in ["aiSupportTitle", "aiSupportType", "aiSupportTagName"] {
        assert!(
            output.code.contains(&format!(
                "type __R_{name} = $OptionsSetupBinding<\"{name}\">;"
            )),
            "setup spread template reference should be captured from the default instance:\n{}",
            output.code
        );
        assert!(
            output
                .code
                .contains(&format!("var {name}: __U<__R_{name}> = (void 0) as any;")),
            "setup spread template reference should be declared in template scope:\n{}",
            output.code
        );
    }
}

#[test]
fn options_api_setup_return_spread_deduplicates_instance_globals() {
    let script = r#"import { defineComponent, useFetch } from '@nuxtjs/composition-api'

export default defineComponent({
    setup() {
        const { $fetch } = useFetch(async () => {})
        const refreshFromSetup = () => $fetch()
        const extra = {}

        return { refreshFromSetup, ...extra }
    },
})
"#;
    let allocator = vize_carton::Allocator::new();
    let (root, _) = vize_parser::parse(&allocator, r#"<button @click="$fetch">Refresh</button>"#);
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
        output
            .code
            .contains(r#"type __R_$fetch = $OptionsSetupBinding<"$fetch">;"#),
        "spread fallback should preserve the setup-return binding type:\n{}",
        output.code
    );
    assert_eq!(
        output.code.matches("var $fetch:").count(),
        1,
        "the spread setup binding should be declared exactly once:\n{}",
        output.code
    );
    assert_eq!(
        output
            .code
            .matches("const $fetch: $InstanceGlobal<'$fetch'>")
            .count(),
        0,
        "an instance-global declaration must not duplicate the spread setup binding:\n{}",
        output.code
    );
    assert!(
        !output.code.contains("__ctx.$fetch"),
        "an instance-global declaration must not duplicate the spread setup binding:\n{}",
        output.code
    );
}

#[test]
fn options_api_without_setup_spread_keeps_instance_global() {
    let script = r#"import { defineComponent } from '@nuxtjs/composition-api'

export default defineComponent({
    setup() {
        return { refreshFromSetup: () => {} }
    },
})
"#;
    let allocator = vize_carton::Allocator::new();
    let (root, _) = vize_parser::parse(&allocator, r#"<button @click="$fetch">Refresh</button>"#);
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

    assert_eq!(
        output
            .code
            .matches("const $fetch = __vize_instance_globals.$fetch;")
            .count(),
        1,
        "instance globals should read the authored instance without a spread setup return:\n{}",
        output.code
    );
    assert!(
        !output.code.contains("type __R_$fetch"),
        "a non-spread setup return must not infer an unrelated setup binding:\n{}",
        output.code
    );
}
