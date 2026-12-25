//! Model macros are repeatable, but their Vue public prop names are unique.
//! The original inputs and name/callee boundaries are measured with Vue 3.5.45.

use vize_carton::cstr;
use vize_compiler_sfc::{
    SfcCompileOptions, SfcError, SfcParseOptions, TemplateCompileOptions, compile_sfc, parse_sfc,
    script_setup_has_semantic_validator_candidates, validate_script_setup_semantics_located,
};

fn assert_error(source: &str, error: &SfcError, name: &str, duplicate: &str) {
    assert_eq!(
        error.code.as_deref(),
        Some("SCRIPT_SETUP_DUPLICATE_MODEL_NAME")
    );
    let quoted = serde_json::to_string(name).expect("quote Vue's model name");
    assert_eq!(error.message, cstr!("duplicate model name {quoted}"));
    let location = error.loc.as_ref().expect("second model call location");
    assert_eq!(
        location.start,
        source.rfind(duplicate).expect("second call")
    );
    assert_eq!(source.get(location.start..location.end), Some(duplicate));
}

fn reject(source: &str, name: &str, duplicate: &str) {
    let descriptor = parse_sfc(source, SfcParseOptions::default()).expect("parse model fixture");
    for (ssr, vapor, is_prod) in [
        (false, false, false),
        (false, false, true),
        (true, false, false),
        (false, true, false),
    ] {
        let error = compile_sfc(
            &descriptor,
            SfcCompileOptions {
                template: TemplateCompileOptions {
                    ssr,
                    vapor,
                    is_prod,
                    ..Default::default()
                },
                vapor,
                ..Default::default()
            },
        )
        .expect_err("a repeated model name must fail before codegen");
        assert_error(source, &error, name, duplicate);
    }
    let setup = descriptor.script_setup.as_ref().expect("script setup");
    assert!(script_setup_has_semantic_validator_candidates(
        &setup.content
    ));
    let error = validate_script_setup_semantics_located(&setup.content, setup.loc.start, source)
        .expect_err("checker and LSP must reject the same model name");
    assert_error(source, &error, name, duplicate);
}

#[test]
fn authored_duplicate_model_names_reject_in_every_sfc_pipeline() {
    for (source, name, duplicate) in [
        (
            include_str!(
                "../../../tests/_fixtures/differential/compiler/model-name-contracts/DuplicateDefault.vue.txt"
            ),
            "modelValue",
            "defineModel()",
        ),
        (
            include_str!(
                "../../../tests/_fixtures/differential/compiler/model-name-contracts/DuplicateExplicitDefault.vue.txt"
            ),
            "modelValue",
            "defineModel('modelValue')",
        ),
        (
            include_str!(
                "../../../tests/_fixtures/differential/compiler/model-name-contracts/DuplicateNamed.vue.txt"
            ),
            "count",
            "defineModel('count')",
        ),
    ] {
        reject(source, name, duplicate);
    }
}

#[test]
fn cooked_names_and_argument_wrappers_preserve_vue_name_identity() {
    for (setup, name, duplicate) in [
        (
            "defineModel(); defineModel();",
            "modelValue",
            "defineModel()",
        ),
        (
            "const a = defineModel(''); const b = defineModel('');",
            "",
            "defineModel('')",
        ),
        (
            r"const a = defineModel('count'); const b = defineModel('co\u0075nt');",
            "count",
            r"defineModel('co\u0075nt')",
        ),
        (
            "const a = defineModel('count'); const b = defineModel(('count'));",
            "count",
            "defineModel(('count'))",
        ),
        (
            "const a = defineModel('count' as const); const b = defineModel('count');",
            "count",
            "defineModel('count')",
        ),
        (
            "const key = 'count'; const a = defineModel(key); const b = defineModel();",
            "modelValue",
            "defineModel()",
        ),
        (
            "const a = defineModel({ default: 1 }); const b = defineModel();",
            "modelValue",
            "defineModel()",
        ),
        (
            "const a = defineModel(`count`); const b = defineModel('count');",
            "count",
            "defineModel('count')",
        ),
        (
            "const key = 'count'; const a = defineModel(`${key}`); const b = defineModel();",
            "modelValue",
            "defineModel()",
        ),
        (
            "const a = (defineModel)('count'); const b = (defineModel)('count');",
            "count",
            "(defineModel)('count')",
        ),
        (
            "const a = (defineModel('count') as unknown), b = defineModel('count');",
            "count",
            "defineModel('count')",
        ),
        (
            r"const a = define\u004dodel('count'); const b = define\u004dodel('count');",
            "count",
            r"define\u004dodel('count')",
        ),
        (
            "const [a, modifiers] = defineModel('count'); const b = defineModel('count');",
            "count",
            "defineModel('count')",
        ),
    ] {
        let source = cstr!(
            "<script setup lang=\"ts\">\n// 雪💙\n{setup}\n</script><template><p /></template>"
        );
        reject(&source, name, duplicate);
    }
}

#[test]
fn distinct_names_and_nonmacro_model_like_calls_remain_valid() {
    for setup in [
        "const a = defineModel('first'); const b = defineModel('second');",
        "const a = defineModel(''); const b = defineModel();",
        "const a = defineModel('count' as const); const b = defineModel();",
        "const a = defineModel(`count`); const b = defineModel();",
        "const key = 'count'; const a = defineModel(key); const b = defineModel('count');",
        "defineModel('first'); defineModel('second');",
        "const a = defineModel('count'); function helper() { return defineModel('count') }",
        "const a = defineModel('count'); if (false) { defineModel('count') }",
        "const a = defineModel('count'); other.defineModel('count');",
        "const a = defineModel('count'); // defineModel('count')",
        "const a = defineModel('count'); const label = \"defineModel('count')\";",
        "function defineModelAlias(value: string) { return value }; const a = defineModelAlias('count'), b = defineModelAlias('count');",
    ] {
        let source =
            cstr!("<script setup lang=\"ts\">{setup}\n</script><template><p /></template>");
        let descriptor = parse_sfc(&source, Default::default()).expect("parse repeatable models");
        let setup = descriptor.script_setup.as_ref().expect("setup content");
        assert!(
            validate_script_setup_semantics_located(&setup.content, setup.loc.start, &source)
                .is_ok(),
            "{source}"
        );
        for (ssr, vapor, is_prod) in [
            (false, false, false),
            (false, false, true),
            (true, false, false),
            (false, true, false),
        ] {
            let result = compile_sfc(
                &descriptor,
                SfcCompileOptions {
                    template: TemplateCompileOptions {
                        ssr,
                        vapor,
                        is_prod,
                        ..Default::default()
                    },
                    vapor,
                    ..Default::default()
                },
            )
            .expect("distinct names and ordinary runtime calls are not duplicates");
            assert_eq!(result.errors.len(), 0, "{source}");
            assert_eq!(result.warnings.len(), 0, "{source}");
        }
    }
}

#[test]
fn typed_model_callees_keep_local_functions_as_runtime_calls() {
    for callee in [
        "defineModel!",
        "(defineModel as typeof defineModel)",
        "(defineModel satisfies typeof defineModel)",
        "defineModel?.",
    ] {
        let setup = cstr!(
            "function defineModel(value: string[]) {{ return value[0] }}\nconst a = {callee}(['first']); const b = {callee}(['second']);"
        );
        let source = cstr!(
            "<script setup lang=\"ts\">{setup}</script><template><p>{{{{a}}}}{{{{b}}}}</p></template>"
        );
        let descriptor = parse_sfc(&source, Default::default()).expect("parse typed callee");
        assert!(
            validate_script_setup_semantics_located(
                &setup,
                descriptor.script_setup.as_ref().unwrap().loc.start,
                &source
            )
            .is_ok()
        );
        for (ssr, vapor, is_prod) in [
            (false, false, false),
            (false, false, true),
            (true, false, false),
            (false, true, false),
        ] {
            let result = compile_sfc(
                &descriptor,
                SfcCompileOptions {
                    template: TemplateCompileOptions {
                        ssr,
                        vapor,
                        is_prod,
                        ..Default::default()
                    },
                    vapor,
                    ..Default::default()
                },
            )
            .expect("type wrappers on a callee opt out of the macro");
            assert_eq!(result.errors.len(), 0);
            assert_eq!(result.warnings.len(), 0);
        }
    }
}

#[test]
fn prepared_script_and_standalone_diagnostics_keep_authored_model_spans() {
    for setup in [
        "const a = defineModel('count'); const b = defineModel('count');",
        "definePage({ name: '雪' });\nconst a = defineModel('count'); const b = defineModel('count');",
        "const LazyPanel = defineLazyHydrationComponent('visible', () => import('./Panel.vue'));\ndefinePage({ name: '雪' });\nconst a = defineModel('count'); const b = defineModel('count');",
    ] {
        let source = cstr!(
            "<script setup lang=\"ts\">\n// 雪💙\n{setup}\n</script><template><p /></template>"
        );
        reject(&source, "count", "defineModel('count')");
        let descriptor = parse_sfc(&source, Default::default()).expect("parse standalone fixture");
        let error = vize_compiler_sfc::compile_script::compile_script(
            &descriptor,
            &Default::default(),
            "Widget",
            false,
            false,
        )
        .err()
        .expect("standalone script assembly shares model name validation");
        assert_error(&source, &error, "count", "defineModel('count')");
        let content = &descriptor
            .script_setup
            .as_ref()
            .expect("inline setup")
            .content;
        let error = vize_compiler_sfc::compile_script::compile_script_setup_inline(
            content,
            "Widget",
            false,
            true,
            false,
            Default::default(),
            None,
            &[],
            "",
            None,
        )
        .err()
        .expect("inline script assembly shares model name validation");
        assert_error(content, &error, "count", "defineModel('count')");
    }
}

#[test]
fn distinct_model_names_preserve_the_complete_ssr_module() {
    let source = include_str!(
        "../../../tests/_fixtures/differential/compiler/model-name-contracts/Layout.vue.txt"
    );
    let expected = include_str!(
        "../../../tests/_fixtures/differential/compiler/model-name-contracts/module.expected.txt"
    );
    let parse = SfcParseOptions {
        filename: "Layout.vue".into(),
        ..Default::default()
    };
    let descriptor = parse_sfc(source, parse.clone()).expect("parse distinct models");
    let result = compile_sfc(
        &descriptor,
        SfcCompileOptions {
            parse,
            template: TemplateCompileOptions {
                ssr: true,
                ..Default::default()
            },
            ..Default::default()
        },
    )
    .expect("different names remain repeatable");
    assert_eq!(result.errors.len(), 0);
    assert_eq!(result.warnings.len(), 0);
    assert_eq!(result.code.as_str(), expected);
}
