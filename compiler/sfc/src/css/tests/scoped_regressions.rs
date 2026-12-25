use super::{CssCompileOptions, compile_css, compile_scoped_css_without_whitespace};

#[test]
fn direct_scoped_css_matches_vite_pipeline_for_nested_and_slotted_rules() {
    let css = ".c { & .d { color: red; } }\n.a > :slotted(.b) { color: blue; }";
    let scope_id = "data-v-x";
    let pipeline = crate::vite_plugin::scope_css_for_pipeline(css, scope_id);
    let expected = compile_css(&pipeline, &CssCompileOptions::default());
    let actual = compile_css(
        css,
        &CssCompileOptions {
            scoped: true,
            scope_id: Some(scope_id.into()),
            ..Default::default()
        },
    );
    assert!(actual.errors.is_empty(), "{:?}", actual.errors);
    assert_eq!(actual.code, expected.code);
}

#[test]
fn test_compile_scoped_css_keeps_functional_pseudo_selector_list_intact() {
    let code = compile_scoped_css_without_whitespace(".btn:is(.a, .b) { color: red; }");

    assert_eq!(code, ".btn[data-v-123]:is(.a,.b){color:red;}");
}

#[test]
fn test_compile_scoped_css_scopes_before_functional_pseudo() {
    let code = compile_scoped_css_without_whitespace(".foo:not(:hover) { color: red; }");

    assert_eq!(code, ".foo[data-v-123]:not(:hover){color:red;}");
}

#[test]
fn test_compile_scoped_css_keeps_functional_pseudo_whitespace_intact() {
    let code = compile_scoped_css_without_whitespace(".card:has(.icon + .label) { color: red; }");

    assert_eq!(code, ".card[data-v-123]:has(.icon+.label){color:red;}");
}

#[test]
fn test_compile_scoped_css_scopes_parent_before_trailing_universal() {
    let code = compile_scoped_css_without_whitespace(".dialog__action-buttons > * { flex: 1; }");

    assert_eq!(code, ".dialog__action-buttons[data-v-123]>*{flex:1;}");
}

#[test]
fn test_compile_scoped_css_scopes_parent_before_universal_pseudo() {
    let code =
        compile_scoped_css_without_whitespace(".dialog__action-buttons>*:hover { flex: 1; }");

    assert_eq!(code, ".dialog__action-buttons[data-v-123]>:hover{flex:1;}");
}

#[test]
fn test_compile_scoped_css_keeps_slotted_parent_combinator() {
    let code = compile_scoped_css_without_whitespace(
        ".card > :slotted(*) { flex: 1; }\
         .card > :slotted(.title),\
         .card > :slotted(.subtitle) { line-height: 1.2; }\
         .card > :slotted(*):not(:last-child) { margin-bottom: 2px; }",
    );

    assert_eq!(
        code,
        ".card>[data-v-123-s]{flex:1;}\
         .card>.title[data-v-123-s],\
         .card>.subtitle[data-v-123-s]{line-height:1.2;}\
         .card>[data-v-123-s]:not(:last-child){margin-bottom:2px;}"
    );
}

/// At-rule blocks keep everything they hold: descriptors pass through
/// verbatim and a rule after a nested at-rule block is still a scoped rule.
/// Selectors and declarations follow `@vue/compiler-sfc` 3.5.45
/// `compileStyle({ scoped: true })`.
const AT_RULE_BODIES: &[(&str, &str)] = &[
    (
        "@font-face { font-family: \"X\"; src: url(\"x.woff2\") format(\"woff2\"); }\n.a { font-family: \"X\"; }",
        "@font-face{ font-family: \"X\"; src: url(\"x.woff2\") format(\"woff2\");}.a[data-v-x]{ font-family: \"X\"; }",
    ),
    (
        "@font-face { font-family: X; src: url(x.woff) }",
        "@font-face{ font-family: X; src: url(x.woff) }",
    ),
    (
        "@font-face { src: url(data:font/woff2;base64,AAAA) }",
        "@font-face{ src: url(data:font/woff2;base64,AAAA) }",
    ),
    (
        "@property --x { syntax: \"<length>\"; inherits: false; initial-value: 0px }",
        "@property --x{ syntax: \"<length>\"; inherits: false; initial-value: 0px }",
    ),
    (
        "@page :first { margin: 1in }",
        "@page :first{ margin: 1in }",
    ),
    (
        "@font-feature-values Font One { @styleset { nice-style: 12; } }",
        "@font-feature-values Font One{@styleset{ nice-style: 12;}}",
    ),
    (
        "@media print { @page { margin: 1in } .a { color: red } }",
        "@media print{@page{ margin: 1in }.a[data-v-x]{ color: red }}",
    ),
    (
        "@layer base { @font-face { font-family: X; src: url(x.woff) } .a { color: red } }",
        "@layer base{@font-face{ font-family: X; src: url(x.woff) }.a[data-v-x]{ color: red }}",
    ),
    (
        "@media (min-width: 1px) { .a { color: red } @media (min-width: 2px) { .b { color: blue } } .c { color: green } }",
        "@media (min-width: 1px){.a[data-v-x]{ color: red }@media (min-width: 2px){.b[data-v-x]{ color: blue }}.c[data-v-x]{ color: green }}",
    ),
    (
        "@layer a { @layer b { .x { color: red } } .y { color: blue } .z { color: green } }\n.after { color: black }",
        "@layer a{@layer b{.x[data-v-x]{ color: red }}.y[data-v-x]{ color: blue }.z[data-v-x]{ color: green }}.after[data-v-x]{ color: black }",
    ),
    (
        "@supports (display: grid) { @media screen { .x { color: red } } }\n.y { color: blue }",
        "@supports (display: grid){@media screen{.x[data-v-x]{ color: red }}}.y[data-v-x]{ color: blue }",
    ),
];

#[test]
fn scoped_css_keeps_descriptors_and_rules_after_nested_at_rule_blocks() {
    for (css, expected) in AT_RULE_BODIES {
        let bump = vize_carton::Allocator::new();
        assert_eq!(
            super::apply_scoped_css(&bump, css, "data-v-x"),
            *expected,
            "css::scoped: {css}"
        );
        assert_eq!(
            crate::style::apply_scoped_css(css, "data-v-x").as_str(),
            *expected,
            "style: {css}"
        );
    }
}

#[test]
fn scoped_style_block_keeps_font_face_and_rules_after_nested_at_rule() {
    let css = "@font-face { font-family: X; src: url(x.woff) }\n@layer ui { @media (min-width: 1px) { .a { color: red } } .b { color: blue } }";
    let code = compile_scoped_css_without_whitespace(css);

    assert_eq!(
        code,
        "@font-face{font-family:X;src:url(\"x.woff\");}@layerui{@media(width>=1px){.a[data-v-123]{color:red;}}.b[data-v-123]{color:#00f;}}"
    );
}
