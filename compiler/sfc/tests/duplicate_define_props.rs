//! Duplicate script-setup props macros must fail before codegen can discard
//! a declaration and leave its binding undefined. Vue 3.5 rejects the second
//! top-level call, including the defineProps nested in withDefaults.

use vize_carton::cstr;
use vize_compiler_sfc::{
    SfcCompileOptions, SfcParseOptions, TemplateCompileOptions, compile_sfc, parse_sfc,
    script_setup_has_semantic_validator_candidates, validate_script_setup_semantics,
};

#[test]
fn duplicate_props_calls_fail_in_every_sfc_target() {
    for (setup, duplicate) in [
        (
            "const a = defineProps<{ a: string }>(); const b = defineProps<{ b: number }>();",
            "defineProps<{ b: number }>()",
        ),
        (
            "defineProps(['a']); defineProps(['b']);",
            "defineProps(['b'])",
        ),
        (
            "const a = withDefaults(defineProps<{ a?: string }>(), { a: 'a' }); const b = defineProps<{ b: number }>();",
            "defineProps<{ b: number }>()",
        ),
        (
            "const a = defineProps<{ a: string }>(); const b = withDefaults(defineProps<{ b?: number }>(), { b: 1 });",
            "defineProps<{ b?: number }>()",
        ),
        (
            "const a = (defineProps<{ a: string }>()); const b = defineProps<{ b: number }>();",
            "defineProps<{ b: number }>()",
        ),
        (
            "const a = defineProps(['a']), b = defineProps(['b']);",
            "defineProps(['b'])",
        ),
        (
            r"defineProps(['a']); d\u0065fineProps(['b']);",
            r"d\u0065fineProps(['b'])",
        ),
        (
            r"define\u0050rops(['a']); define\u0050rops(['b']);",
            r"define\u0050rops(['b'])",
        ),
        (
            r"define\u0050rops(['a']); defineProps(['b']);",
            "defineProps(['b'])",
        ),
        (
            r"defineProps(['a']); define\u0050rops(['b']);",
            r"define\u0050rops(['b'])",
        ),
        (
            "(defineProps)(['a']); (defineProps)(['b']);",
            "(defineProps)(['b'])",
        ),
        (
            "const a = (defineProps(['a']) as unknown); const b = (defineProps(['b']) as unknown);",
            "defineProps(['b'])",
        ),
    ] {
        assert!(script_setup_has_semantic_validator_candidates(setup));
        let source = cstr!(
            "<script setup lang=\"ts\">\n// 💙\n{setup}\n</script><template><p /></template>"
        );
        let descriptor =
            parse_sfc(&source, SfcParseOptions::default()).expect("parse duplicate macro fixture");
        let start = source.find(duplicate).expect("second macro");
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
            .expect_err("duplicate defineProps must be rejected before codegen");
            assert_eq!(
                error.code.as_deref(),
                Some("SCRIPT_SETUP_DUPLICATE_DEFINE_PROPS")
            );
            assert_eq!(error.message.as_str(), "duplicate defineProps() call");
            let loc = error.loc.expect("second call location");
            assert_eq!(loc.start, start);
            assert_eq!(source.get(loc.start..loc.end), Some(duplicate));
        }
        let error = validate_script_setup_semantics(&setup)
            .expect_err("checker and LSP also reject duplicates");
        assert_eq!(
            error.code.as_deref(),
            Some("SCRIPT_SETUP_DUPLICATE_DEFINE_PROPS")
        );
    }
}

#[test]
fn typed_callees_remain_ordinary_runtime_calls_in_every_sfc_target() {
    for callee in [
        "defineProps!",
        "(defineProps as typeof defineProps)",
        "(defineProps satisfies typeof defineProps)",
        "defineProps?.",
    ] {
        let setup = cstr!(
            "function defineProps(value: string[]) {{ return value[0] }}\nconst a = {callee}(['a']); const b = {callee}(['b']);"
        );
        assert!(validate_script_setup_semantics(&setup).is_ok(), "{callee}");
        let source = cstr!(
            "<script setup lang=\"ts\">{setup}</script><template><p>{{{{a}}}}{{{{b}}}}</p></template>"
        );
        let descriptor =
            parse_sfc(&source, Default::default()).expect("parse runtime callee control");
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
            .expect("a cast or non-null assertion on the callee opts out of the macro");
            assert_eq!(result.errors.len(), 0);
            assert_eq!(result.warnings.len(), 0);
        }
    }
}

#[test]
fn text_that_is_not_a_second_top_level_macro_stays_valid() {
    for source in [
        "const props = defineProps(['a']); // defineProps(['b'])",
        "const props = defineProps(['a']); const label = 'defineProps()';",
        "const props = defineProps(['a']); function helper() { defineProps(['b']); }",
        "const props = defineProps(['a']); other.defineProps(['b']);",
        "const props = withDefaults(defineProps<{ a?: string }>(), { a: 'a' });",
        "// defineProps()\ndefineProps(['a']);",
    ] {
        assert_eq!(
            validate_script_setup_semantics(source)
                .err()
                .map(|error| error.message),
            None,
            "{source}"
        );
    }
}

#[test]
fn single_props_macro_keeps_its_pinned_ssr_module() {
    let source = include_str!(
        "../../../tests/_fixtures/differential/compiler/single-props-macro-control/Layout.vue.txt"
    );
    let expected = include_str!(
        "../../../tests/_fixtures/differential/compiler/single-props-macro-control/module.expected.txt"
    );
    let parse = SfcParseOptions {
        filename: "Layout.vue".into(),
        ..Default::default()
    };
    let descriptor = parse_sfc(source, parse.clone()).expect("parse pinned single-macro control");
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
    .expect("one defineProps plus a macro-like comment must compile");
    assert_eq!(result.errors.len(), 0);
    assert_eq!(result.warnings.len(), 0);
    assert_eq!(result.code.as_str(), expected);
}

#[test]
fn pinned_duplicate_sfc_rejects_the_second_macro() {
    let source = include_str!(
        "../../../tests/_fixtures/differential/compiler/single-props-macro-control/Duplicate.vue.txt"
    );
    let descriptor =
        parse_sfc(source, SfcParseOptions::default()).expect("parse reported duplicate props SFC");
    let error = compile_sfc(&descriptor, SfcCompileOptions::default())
        .expect_err("reported duplicate props must not generate a broken module");
    assert_eq!(
        error.code.as_deref(),
        Some("SCRIPT_SETUP_DUPLICATE_DEFINE_PROPS")
    );
    assert_eq!(error.message.as_str(), "duplicate defineProps() call");
    let loc = error.loc.expect("authored second call range");
    assert_eq!(
        source.get(loc.start..loc.end),
        Some("defineProps<{ b: number }>()")
    );
    assert_eq!(
        (
            loc.start_line,
            loc.start_column,
            loc.end_line,
            loc.end_column
        ),
        (3, 11, 3, 39)
    );
}
