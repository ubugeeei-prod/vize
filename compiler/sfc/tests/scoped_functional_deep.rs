//! Vue 3.5.48 compileStyle scoped selector cases, including CSS that a
//! browser-target transform can produce from an ordinary selector list.
use vize_carton::cstr;
use vize_compiler_sfc::{
    CssCompileOptions, SfcCompileOptions, SfcParseOptions, compile_css, compile_sfc, parse_sfc,
    vite_plugin::scope_css_for_pipeline,
};

#[test]
fn scoped_functional_deep_branches_keep_their_own_scope_boundaries() {
    for (selector, expected) in [
        (".a >>> .b :is(:deep(.c))", ".a[data-v-x] .b :is(.c)"),
        (":global(.dark) :is(.r :deep(.a))", ".dark"),
        (":is(.r :deep(.a)) :global(.g)", ".g"),
        (
            ":is(.r :deep(.a)) :slotted(.s)",
            ":is(.r[data-v-x] .a) .s[data-v-x-s]",
        ),
        (
            ":where(.r :deep(.a), .r :deep(.b)) ::v-slotted(.s:hover)",
            ":where(.r[data-v-x] .a, .r[data-v-x] .b) .s[data-v-x-s]:hover",
        ),
        (
            r":is(.r :deep(.\é), .s :deep(.b))",
            r":is(.r[data-v-x] .\é, .s[data-v-x] .b)",
        ),
        (".a >>> .b :is(::v-deep(.c))", ".a[data-v-x] .b :is( .c)"),
        (".a /deep/ .b :is(::v-deep(.c))", ".a[data-v-x] .b :is( .c)"),
        (
            ".r:is(.a:deep(.b), .c:deep(.d))",
            ".r[data-v-x]:is(.a .b, .c .d)",
        ),
        (
            r#":is(.r :deep(.a), [data-name=":deep(.x)"])"#,
            r#":is(.r[data-v-x] .a, [data-name=":deep(.x)"][data-v-x])"#,
        ),
        (
            ":is(.a :deep(.b), .c :deep(.d)) .tail",
            ":is(.a[data-v-x] .b, .c[data-v-x] .d) .tail",
        ),
        (
            ":is(.root :deep(.a), .root :deep(.b))",
            ":is(.root[data-v-x] .a, .root[data-v-x] .b)",
        ),
        (
            ":where(.root :deep(.a), .root :deep(.b))",
            ":where(.root[data-v-x] .a, .root[data-v-x] .b)",
        ),
        (
            ":is(.root :deep(#a), .root :deep(.b)):hover",
            ":is(.root[data-v-x] #a, .root[data-v-x] .b):hover",
        ),
        (
            ":is(:deep(.a), :deep(.b))",
            ":is([data-v-x] .a, [data-v-x] .b)",
        ),
        (
            ":where(:is(.r :deep(.a), .s :deep(.b)), .c)",
            ":where(:is(.r[data-v-x] .a, .s[data-v-x] .b), .c[data-v-x])",
        ),
        (
            ":is(.r :deep(.a), .local) .tail",
            ":is(.r[data-v-x] .a) .tail, :is(.local) .tail[data-v-x]",
        ),
        (
            ":is(.a :deep(.b), .local) :deep(.tail)",
            ":is(.a[data-v-x] .b) .tail, :is(.local[data-v-x]) .tail",
        ),
        (
            ":is(.r :deep(.a), .local) .tail :deep(.b)",
            ":is(.r[data-v-x] .a) .tail .b, :is(.local) .tail[data-v-x] .b",
        ),
        (
            ":where(.r :deep(.a), .local) :is(.q :deep(.b))",
            ":where(.r[data-v-x] .a) :is(.q .b), :where(.local)[data-v-x] :is(.q .b)",
        ),
        (
            ":is(.r :deep(.a), .local):deep(.b)",
            ":is(.r[data-v-x] .a) .b, :is(.local[data-v-x]) .b",
        ),
        (
            ":is(.r :deep(.a), .local) :slotted(.b)",
            ":is(.r[data-v-x] .a) .b[data-v-x-s], :is(.local[data-v-x]) .b[data-v-x-s]",
        ),
        (
            ":where(.p, .q) > :is(.r :deep(.a), .s :deep(.b))",
            ":where(.p, .q)[data-v-x] > :is(.r .a, .s .b)",
        ),
        (
            ":is(.p, .q):hover :where(.r :deep(.a), .s :deep(.b))",
            ":is(.p, .q)[data-v-x]:hover :where(.r .a, .s .b)",
        ),
        (
            ":not(:is(.x)) > :is(.r :deep(.a), .s :deep(.b))",
            ":not(:is(.x)) > :is(.r[data-v-x] .a, .s[data-v-x] .b)",
        ),
        (
            ".root :is(:deep(.a), :deep(.b))",
            ".root[data-v-x] :is(.a, .b)",
        ),
        (
            ".root > :where(.x :deep(.a), .local)",
            ".root[data-v-x] > :where(.x .a, .local)",
        ),
        (
            ".root:has(:deep(.a), :deep(.b))",
            ".root[data-v-x]:has(.a, .b)",
        ),
        (
            ".root:not(:deep(.a), :deep(.b))",
            ".root[data-v-x]:not(.a, .b)",
        ),
        (":is(:global(.g), .r :deep(.b))", ":is(.g, .r[data-v-x] .b)"),
        (
            ":is(:slotted(.s), .r :deep(.b))",
            ":is(.s[data-v-x-s], .r[data-v-x] .b)",
        ),
        (
            ":is(.r ::v-deep(.a), .s ::v-deep(.b))",
            ":is(.r[data-v-x] .a, .s[data-v-x] .b)",
        ),
        (".r :deep(:is(.a, .b))", ".r[data-v-x] :is(.a, .b)"),
        (":is(.a, .b) .tail", ":is(.a, .b) .tail[data-v-x]"),
        (
            r#":is(.r :deep([title="a,b"]), .s :deep(.c\,d))"#,
            r#":is(.r[data-v-x] [title="a,b"], .s[data-v-x] .c\,d)"#,
        ),
    ] {
        let css = cstr!("{selector}{{color:red}}");
        let expected = cstr!("{expected}{{color:red}}");
        let source = cstr!("<template><div/></template><style scoped>{css}</style>");
        let descriptor = parse_sfc(&source, SfcParseOptions::default()).unwrap();
        let result = compile_sfc(
            &descriptor,
            SfcCompileOptions {
                scope_id: Some("x".into()),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(result.css.as_deref(), Some(expected.as_str()), "SFC: {css}");
        assert_eq!(
            scope_css_for_pipeline(&css, "data-v-x"),
            expected,
            "pipeline: {css}"
        );
        for minify in [false, true] {
            let plain = CssCompileOptions {
                minify,
                ..Default::default()
            };
            let reference = compile_css(&expected, &plain);
            assert!(reference.errors.is_empty(), "{css}: {:?}", reference.errors);
            let actual = compile_css(
                &css,
                &CssCompileOptions {
                    scope_id: Some("data-v-x".into()),
                    scoped: true,
                    ..plain
                },
            );
            assert_eq!(
                serde_json::to_value(actual).unwrap(),
                serde_json::to_value(reference).unwrap(),
                "compile_css: {css}"
            );
        }
    }
}

#[test]
fn scoped_functional_deep_matches_the_pinned_ssr_and_css_reference() {
    let parse = SfcParseOptions {
        filename: "Layout.vue".into(),
        ..Default::default()
    };
    let descriptor = parse_sfc(
        include_str!(
            "../../../tests/_fixtures/differential/compiler/scoped-functional-deep/Layout.vue.txt"
        ),
        parse.clone(),
    )
    .unwrap();
    let result = compile_sfc(
        &descriptor,
        SfcCompileOptions {
            parse,
            template: vize_compiler_sfc::TemplateCompileOptions {
                ssr: true,
                ..Default::default()
            },
            ..Default::default()
        },
    )
    .unwrap();
    assert!(result.errors.is_empty(), "{:?}", result.errors);
    assert!(result.warnings.is_empty(), "{:?}", result.warnings);
    assert_eq!(
        result.code.as_str(),
        include_str!(
            "../../../tests/_fixtures/differential/compiler/scoped-functional-deep/module.expected.txt"
        )
    );
    assert_eq!(
        result.css.as_deref(),
        Some(include_str!(
            "../../../tests/_fixtures/differential/compiler/scoped-functional-deep/style.expected.css"
        ))
    );
}

#[test]
fn selector_scanning_handles_utf8_escapes_and_deeply_nested_lists() {
    for (css, expected) in [
        (
            r".\é,.b{color:red}",
            r".\é[data-v-x],.b[data-v-x]{color:red}",
        ),
        (r".r :deep(.\é){color:red}", r".r[data-v-x] .\é{color:red}"),
    ] {
        assert_eq!(scope_css_for_pipeline(css, "data-v-x"), expected);
    }
    let start = ":is(".repeat(96);
    let end = ")".repeat(96);
    let css = cstr!("{start}.r :deep(.a), .s :deep(.b){end}{{color:red}}");
    let expected = cstr!("{start}.r[data-v-x] .a, .s[data-v-x] .b{end}{{color:red}}");
    assert_eq!(scope_css_for_pipeline(&css, "data-v-x"), expected);
}
