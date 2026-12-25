//! Reject singleton macros before codegen drops an earlier public contract.
//! References are the actual macro positions accepted by Vue 3.5.45.

use vize_carton::cstr;
use vize_compiler_sfc::{
    SfcCompileOptions, SfcParseOptions, TemplateCompileOptions, compile_sfc, parse_sfc,
    script_setup_has_semantic_validator_candidates, validate_script_setup_semantics,
};

fn contract(name: &str) -> (&'static str, &'static str) {
    match name {
        "defineEmits" => (
            "SCRIPT_SETUP_DUPLICATE_DEFINE_EMITS",
            "duplicate defineEmits() call",
        ),
        "defineOptions" => (
            "SCRIPT_SETUP_DUPLICATE_DEFINE_OPTIONS",
            "duplicate defineOptions() call",
        ),
        "defineSlots" => (
            "SCRIPT_SETUP_DUPLICATE_DEFINE_SLOTS",
            "duplicate defineSlots() call",
        ),
        "defineExpose" => (
            "SCRIPT_SETUP_DUPLICATE_DEFINE_EXPOSE",
            "duplicate defineExpose() call",
        ),
        _ => unreachable!("test must name a known singleton macro"),
    }
}

fn reject(source: &str, name: &str, duplicate: &str) {
    let descriptor =
        parse_sfc(source, SfcParseOptions::default()).expect("parse singleton fixture");
    let (code, message) = contract(name);
    let start = source.rfind(duplicate).expect("second macro call");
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
        .expect_err("second singleton call must fail before codegen");
        assert_eq!(error.code.as_deref(), Some(code));
        assert_eq!(error.message.as_str(), message);
        let loc = error.loc.expect("second call location");
        assert_eq!(loc.start, start);
        assert_eq!(source.get(loc.start..loc.end), Some(duplicate));
    }
    let setup = descriptor.script_setup.expect("authored setup");
    assert!(script_setup_has_semantic_validator_candidates(
        &setup.content
    ));
    let error = validate_script_setup_semantics(&setup.content)
        .expect_err("checker and LSP must reject the same singleton");
    assert_eq!(error.code.as_deref(), Some(code));
    assert_eq!(error.message.as_str(), message);
}

#[test]
fn authored_singleton_inputs_reject_in_every_sfc_pipeline() {
    for (source, name, duplicate, columns) in [
        (
            include_str!(
                "../../../tests/_fixtures/differential/compiler/singleton-macro-calls/DuplicateEmits.vue.txt"
            ),
            "defineEmits",
            "defineEmits(['second'])",
            (11, 34),
        ),
        (
            include_str!(
                "../../../tests/_fixtures/differential/compiler/singleton-macro-calls/DuplicateOptions.vue.txt"
            ),
            "defineOptions",
            "defineOptions({ name: 'Second' })",
            (1, 34),
        ),
        (
            include_str!(
                "../../../tests/_fixtures/differential/compiler/singleton-macro-calls/DuplicateSlots.vue.txt"
            ),
            "defineSlots",
            "defineSlots()",
            (11, 24),
        ),
        (
            include_str!(
                "../../../tests/_fixtures/differential/compiler/singleton-macro-calls/DuplicateExpose.vue.txt"
            ),
            "defineExpose",
            "defineExpose({ second: 2 })",
            (1, 28),
        ),
    ] {
        reject(source, name, duplicate);
        let descriptor = parse_sfc(source, Default::default()).expect("parse exact range witness");
        let error = compile_sfc(&descriptor, Default::default()).expect_err("duplicate singleton");
        let loc = error.loc.expect("original SFC range");
        assert_eq!(
            (
                loc.start_line,
                loc.start_column,
                loc.end_line,
                loc.end_column
            ),
            (3, columns.0, 3, columns.1)
        );
    }
}

#[test]
fn declarations_wrappers_and_escaped_macro_names_keep_the_second_range() {
    for (setup, name, duplicate) in [
        (
            "const a = defineEmits(['a']), b = defineEmits(['b']);",
            "defineEmits",
            "defineEmits(['b'])",
        ),
        (
            "const a = (defineEmits<{ a: [] }>()); const b = (defineEmits<{ b: [] }>() as unknown);",
            "defineEmits",
            "defineEmits<{ b: [] }>()",
        ),
        (
            "const a = defineSlots(), b = defineSlots();",
            "defineSlots",
            "defineSlots()",
        ),
        (
            "const a = defineSlots<{ a(): void }>(); const b = (defineSlots<{ b(): void }>());",
            "defineSlots",
            "defineSlots<{ b(): void }>()",
        ),
        (
            "(defineOptions({ name: 'First' })); (defineOptions({ name: 'Second' }));",
            "defineOptions",
            "defineOptions({ name: 'Second' })",
        ),
        (
            "defineOptions({ name: 'First' }); defineOptions();",
            "defineOptions",
            "defineOptions()",
        ),
        (
            "defineExpose(); (defineExpose({ value: 1 }));",
            "defineExpose",
            "defineExpose({ value: 1 })",
        ),
        (
            r"defineEmits(['first']); d\u0065fineEmits(['second']);",
            "defineEmits",
            r"d\u0065fineEmits(['second'])",
        ),
        (
            r"defineSlots(); d\u0065fineSlots();",
            "defineSlots",
            r"d\u0065fineSlots()",
        ),
        (
            r"defineOptions({name:'First'}); d\u0065fineOptions({name:'Second'});",
            "defineOptions",
            r"d\u0065fineOptions({name:'Second'})",
        ),
        (
            r"defineExpose(); d\u0065fineExpose();",
            "defineExpose",
            r"d\u0065fineExpose()",
        ),
        (
            "(defineEmits)(['a']); (defineEmits)(['b']);",
            "defineEmits",
            "(defineEmits)(['b'])",
        ),
        (
            "const a = (defineSlots)(), b = (defineSlots)();",
            "defineSlots",
            "(defineSlots)()",
        ),
        (
            "(defineOptions)({name:'First'}); (defineOptions)({name:'Second'});",
            "defineOptions",
            "(defineOptions)({name:'Second'})",
        ),
        (
            "(defineExpose)(); (defineExpose)();",
            "defineExpose",
            "(defineExpose)()",
        ),
    ] {
        let source = cstr!(
            "<script setup lang=\"ts\">\n// 💙\n{setup}\n</script><template><p /></template>"
        );
        reject(&source, name, duplicate);
    }
}

#[test]
fn escaped_identifiers_keep_the_second_range_in_all_targets() {
    for (name, escaped, first, second) in [
        (
            "defineEmits",
            r"define\u0045mits",
            "['first']",
            "['second']",
        ),
        (
            "defineOptions",
            r"define\u004fptions",
            "{ name: 'First' }",
            "{ name: 'Second' }",
        ),
        ("defineSlots", r"define\u0053lots", "", ""),
        (
            "defineExpose",
            r"define\u0045xpose",
            "{ first: 1 }",
            "{ second: 2 }",
        ),
    ] {
        for (a, b) in [(escaped, escaped), (escaped, name), (name, escaped)] {
            let duplicate = cstr!("{b}({second})");
            let source = cstr!(
                "<script setup lang=\"ts\">\n{a}({first}); {duplicate};\n</script><template><p /></template>"
            );
            reject(&source, name, &duplicate);
        }
    }
}

#[test]
fn callee_type_assertions_keep_local_runtime_functions_outside_macro_matching() {
    for name in [
        "defineEmits",
        "defineOptions",
        "defineSlots",
        "defineExpose",
    ] {
        for callee in [
            cstr!("{name}!"),
            cstr!("({name} as typeof {name})"),
            cstr!("({name} satisfies typeof {name})"),
            cstr!("{name}?."),
        ] {
            let setup = cstr!(
                "function {name}(value: string[]) {{ return value[0] }}\nconst a = {callee}(['a']); const b = {callee}(['b']);"
            );
            assert!(validate_script_setup_semantics(&setup).is_ok(), "{callee}");
            let source = cstr!(
                "<script setup lang=\"ts\">{setup}</script><template><p>{{{{a}}}}{{{{b}}}}</p></template>"
            );
            let descriptor =
                parse_sfc(&source, Default::default()).expect("parse local runtime calls");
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
                .expect("typed callee is not a compiler macro");
                assert_eq!(result.errors.len(), 0);
                assert_eq!(result.warnings.len(), 0);
            }
        }
    }
}

#[test]
fn macro_like_text_nested_calls_and_multiple_models_are_not_duplicates() {
    for source in [
        "defineEmits(['first']); function helper() { defineEmits(['nested']); }",
        "defineSlots(); function helper() { defineSlots(); }",
        "defineOptions({ name: 'First' }); function helper() { defineOptions({ name: 'Nested' }); }",
        "defineExpose({ first: 1 }); function helper() { defineExpose({ nested: 2 }); }",
        "defineEmits(['first']); // defineEmits(['comment'])",
        "defineOptions({name:'First'}); const text = 'defineOptions({})';",
        "defineSlots(); other.defineSlots();",
        "defineExpose({first:1}); other.defineExpose({second:2});",
        "const runtime = defineExpose({runtime:1}); defineExpose({macro:2});",
        "defineExpose({macro:1}); const runtime = defineExpose({runtime:2});",
        "defineOptions(); defineOptions(); defineOptions({name:'Only'});",
        "const first = defineModel('first'); const second = defineModel('second');",
        "defineProps(['value']); defineEmits(['change']); defineOptions({name:'Only'}); defineSlots(); defineExpose();",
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
fn one_of_each_singleton_preserves_the_complete_ssr_module() {
    let source = include_str!(
        "../../../tests/_fixtures/differential/compiler/singleton-macro-calls/Layout.vue.txt"
    );
    let expected = include_str!(
        "../../../tests/_fixtures/differential/compiler/singleton-macro-calls/module.expected.txt"
    );
    let parse = SfcParseOptions {
        filename: "Layout.vue".into(),
        ..Default::default()
    };
    let descriptor = parse_sfc(source, parse.clone()).expect("parse one-of-each control");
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
    .expect("one of each singleton must remain valid");
    assert_eq!(result.errors.len(), 0);
    assert_eq!(result.warnings.len(), 0);
    assert_eq!(result.code.as_str(), expected);
}
