//! Vue 3.5.48 compileStyle scoped selector cases and regressions for
//! legacy markers and repeated mixed :has() continuations.
use vize_carton::{String, cstr};
use vize_compiler_sfc::{
    CssCompileOptions, SfcCompileOptions, SfcParseOptions, compile_css, compile_sfc, parse_sfc,
    vite_plugin::scope_css_for_pipeline,
};

#[test]
fn scoped_functional_deep_branches_keep_their_own_scope_boundaries() {
    for (selector, expected) in [
        (".a >>> .b :is(:deep(.c))", ".a[data-v-x] .b :is(.c)"),
        (
            ".root :is(.r :deep(.a), .local) :slotted(.k)",
            ".root :is(.r .a, .local) .k[data-v-x-s]",
        ),
        (
            ".root :is(.r :deep(.a), .local)",
            ".root[data-v-x] :is(.r .a, .local)",
        ),
        (
            ".root :where(.r :deep(.a), .local) ::v-slotted(.k:hover)",
            ".root :where(.r .a, .local) .k[data-v-x-s]:hover",
        ),
        (
            ":is(.p) :is(.r :deep(.a), .local) :slotted(.k)",
            ":is(.p) :is(.r .a, .local) .k[data-v-x-s]",
        ),
        (
            ".root :is(.x :deep(.y)) :is(.r :deep(.a), .local) :slotted(.k)",
            ".root :is(.x .y) :is(.r .a, .local) .k[data-v-x-s]",
        ),
        (
            ".root :is(.x :deep(.y)) :deep(.z) :slotted(.k)",
            ".root[data-v-x] :is(.x .y) .z .k[data-v-x-s]",
        ),
        (
            r#".root :is(.r :deep(.a), .local) [title=":slotted(.k)"]"#,
            r#".root[data-v-x] :is(.r .a, .local) [title=":slotted(.k)"]"#,
        ),
        (
            ".root :is(.a >>> .b, .c ::v-deep(.d))",
            ".root[data-v-x] :is(.a .b, .c .d)",
        ),
        (
            ".root :is(.a /deep/ .b, .c ::v-deep .d, :deep(.e))",
            ".root[data-v-x] :is(.a .b, .c .d, .e)",
        ),
        (
            ":is(.a >>> .b, .c /deep/ .d)",
            ":is(.a[data-v-x] .b, .c[data-v-x] .d)",
        ),
        (
            ".root :is(.a >>> .b, .c ::v-deep .d)",
            ".root[data-v-x] :is(.a .b, .c .d)",
        ),
        (
            r#".root :is([title=">>> /deep/ ::v-deep"], .c :deep(.d))"#,
            r#".root[data-v-x] :is([title=">>> /deep/ ::v-deep"], .c .d)"#,
        ),
        (":is(.r :deep(.a)) >>> .b", ":is(.r[data-v-x] .a) .b"),
        (":is(.r :deep(.a))/deep/.b", ":is(.r[data-v-x] .a) .b"),
        (":is(.r :deep(.a)) ::v-deep .b", ":is(.r[data-v-x] .a) .b"),
        (
            ":is(.r :deep(.a), .local) >>> .b",
            ":is(.r[data-v-x] .a) .b, :is(.local[data-v-x]) .b",
        ),
        (
            ".root :is(:deep(.a), .local\u{a0})",
            ".root[data-v-x] :is(.a, .local\u{a0})",
        ),
        (
            ".root :is(:deep(.a),\x0c.local\x0c)",
            ".root[data-v-x] :is(.a, .local)",
        ),
        (
            ".root\u{3000} :is(:deep(.a), .local\u{3000})",
            ".root\u{3000}[data-v-x] :is(.a, .local\u{3000})",
        ),
        (
            ":is(.r\u{a0} :deep(.a), .local\u{3000})",
            ":is(.r\u{a0}[data-v-x] .a, .local\u{3000}[data-v-x])",
        ),
        (
            ":has(.r :deep(.a), .b, #c) .tail",
            ":has(.r[data-v-x] .a) .tail, :has(.b) .tail[data-v-x], :has(#c) .tail[data-v-x]",
        ),
        (
            ":has(.r :deep(.a), .local) :where(.a,.b)",
            ":has(.r[data-v-x] .a) :where(.a,.b), :has(.local) :where(.a[data-v-x],.b[data-v-x])",
        ),
        (
            ":has(.r :deep(.a), .local) * :where(.a,.b)",
            ":has(.r[data-v-x] .a) * :where(.a,.b), :has(.local) *[data-v-x] :where(.a,.b)",
        ),
        (
            ":has(.r :deep(.a), .local) > *:hover :is(.x)",
            ":has(.r[data-v-x] .a) > *:hover :is(.x), :has(.local) > *[data-v-x]:hover :is(.x)",
        ),
        (
            ":has(.r :deep(.a), .local) * :where(.a,.b) :slotted(.k)",
            ":has(.r[data-v-x] .a) * :where(.a,.b) .k[data-v-x-s], :has(.local) * :where(.a,.b) .k[data-v-x-s]",
        ),
        (
            ":has(.r :deep(.a), .local) :is(.x)",
            ":has(.r[data-v-x] .a) :is(.x), :has(.local) :is(.x[data-v-x])",
        ),
        (
            ":has(.r :deep(.a), .local) > :where(.a,.b):hover",
            ":has(.r[data-v-x] .a) > :where(.a,.b):hover, :has(.local) > :where(.a[data-v-x],.b[data-v-x]):hover",
        ),
        (
            ":has(.r :deep(.a), .local) :is(.p) :where(.a,.b)",
            ":has(.r[data-v-x] .a) :is(.p) :where(.a,.b), :has(.local) :is(.p[data-v-x]) :where(.a,.b)",
        ),
        (
            ":has(.r :deep(.a), .local) .p :where(.a,.b)",
            ":has(.r[data-v-x] .a) .p :where(.a,.b), :has(.local) .p[data-v-x] :where(.a,.b)",
        ),
        (
            ":has(.r :deep(.a), .local) :where(.a,.b) .p",
            ":has(.r[data-v-x] .a) :where(.a,.b) .p, :has(.local) :where(.a,.b) .p[data-v-x]",
        ),
        (
            ":has(.r :deep(.a), .local) :where(.a,.b) :slotted(.k)",
            ":has(.r[data-v-x] .a) :where(.a,.b) .k[data-v-x-s], :has(.local) :where(.a[data-v-x],.b[data-v-x]) .k[data-v-x-s]",
        ),
        (
            ":has(.r :deep(.a), .b, #c) :has(.s :deep(.d)) .tail",
            ":has(.r[data-v-x] .a) :has(.s .d) .tail, :has(.b) :has(.s[data-v-x] .d) .tail, :has(#c) :has(.s[data-v-x] .d) .tail",
        ),
        (
            ":has(.r :deep(.a), .b, #c) :has(.s :deep(.d), .e) .tail",
            ":has(.r[data-v-x] .a) :has(.s .d, .e) .tail, :has(.b, #c) :has(.s[data-v-x] .d) .tail, :has(.b, #c) :has(.e) .tail[data-v-x]",
        ),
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
fn pipeline_scopes_the_first_outer_list_after_other_pseudos() {
    for (selector, expected) in [
        (
            ":has(.local) :where(.a,.b)",
            ":has(.local) :where(.a[data-v-x],.b[data-v-x])",
        ),
        (
            ":not(:is(.x)) > :is(.y)",
            ":not(:is(.x)) > :is(.y[data-v-x])",
        ),
        (":has(*) :is(.x)", ":has(*) :is(.x[data-v-x])"),
        (
            ":has(.local) * * :is(.x)",
            ":has(.local) *[data-v-x] * :is(.x)",
        ),
        (":is(.p) * :where(.x)", ":is(.p[data-v-x]) * :where(.x)"),
        (
            ":has(.local) * :is(.x) .p",
            ":has(.local) * :is(.x) .p[data-v-x]",
        ),
        (
            r#":has([title=":is(.x)"]):where(.a,.b)"#,
            r#":has([title=":is(.x)"]):where(.a[data-v-x],.b[data-v-x])"#,
        ),
    ] {
        let css = cstr!("{selector}{{color:red}}");
        assert_eq!(
            scope_css_for_pipeline(&css, "data-v-x"),
            cstr!("{expected}{{color:red}}"),
            "{css}"
        );
    }
}

#[test]
fn mixed_has_chains_share_the_local_continuation() {
    for count in [2, 6, 14] {
        let chain = ":has(.r :deep(.a), .b, .c) ".repeat(count);
        let css = cstr!("{chain}.tail{{color:red}}");
        let output = scope_css_for_pipeline(&css, "data-v-x");
        // One selector per possible first deep boundary, plus the two
        // independent local branches of the final :has().
        let mut expected = String::default();
        for boundary in 0..count {
            expected.push_str(&":has(.b, .c) ".repeat(boundary));
            expected.push_str(":has(.r[data-v-x] .a) ");
            expected.push_str(&":has(.r .a, .b, .c) ".repeat(count - boundary - 1));
            expected.push_str(".tail, ");
        }
        let prefix = ":has(.b, .c) ".repeat(count - 1);
        expected.push_str(&prefix);
        expected.push_str(":has(.b) .tail[data-v-x], ");
        expected.push_str(&prefix);
        expected.push_str(":has(.c) .tail[data-v-x]{color:red}");
        assert_eq!(output, expected);
    }
}

#[test]
fn scoped_functional_deep_matches_the_pinned_ssr_and_css_reference() {
    assert_scoped_reference(
        include_str!(
            "../../../tests/_fixtures/differential/compiler/scoped-functional-deep/Layout.vue.txt"
        ),
        include_str!(
            "../../../tests/_fixtures/differential/compiler/scoped-functional-deep/module.expected.txt"
        ),
        include_str!(
            "../../../tests/_fixtures/differential/compiler/scoped-functional-deep/style.expected.css"
        ),
    );
    assert_scoped_reference(
        include_str!(
            "../../../tests/_fixtures/differential/compiler/scoped-functional-tail/Layout.vue.txt"
        ),
        include_str!(
            "../../../tests/_fixtures/differential/compiler/scoped-functional-tail/module.expected.txt"
        ),
        include_str!(
            "../../../tests/_fixtures/differential/compiler/scoped-functional-tail/style.expected.css"
        ),
    );
}

fn assert_scoped_reference(source: &str, module: &str, css: &str) {
    let parse = SfcParseOptions {
        filename: "Layout.vue".into(),
        ..Default::default()
    };
    let descriptor = parse_sfc(source, parse.clone()).unwrap();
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
    assert_eq!(result.code.as_str(), module);
    assert_eq!(result.css.as_deref(), Some(css));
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
