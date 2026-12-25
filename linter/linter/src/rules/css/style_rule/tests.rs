use vize_ir_l1::css::lang::StyleLanguage;

use super::super::{
    CssLinter, NoIdSelectors, NoImportant, PreferLogicalProperties, RequireFontDisplay, StyleRule,
};

/// The `!important` flags `css/no-important` reports in a block at offset 10.
fn flags(language: StyleLanguage, source: &str) -> Vec<String> {
    findings(Box::new(NoImportant), language, source)
}

/// The text of each finding of `rule` in a block at offset 10.
fn findings(rule: Box<dyn StyleRule>, language: StyleLanguage, source: &str) -> Vec<String> {
    let mut linter = CssLinter::new();
    linter.add_style_rule(rule);
    linter
        .lint_block(source, 10, language, true)
        .diagnostics
        .iter()
        .map(|diagnostic| {
            let start = diagnostic.start as usize - 10;
            let end = diagnostic.end as usize - 10;
            source.get(start..end).unwrap().to_owned()
        })
        .collect()
}

#[test]
fn css_flags_are_terminal_top_level_value_tokens() {
    let css = StyleLanguage::Css;
    assert_eq!(
        flags(css, ".a { width: 1px !/**/IMPORTANT; }"),
        ["!/**/IMPORTANT"]
    );
    // A function before the flag is consumed whole.
    assert_eq!(
        flags(css, "a{opacity:min(10%,90%)!important}"),
        ["!important"]
    );
    assert_eq!(
        flags(css, ".a { &:hover { color: red !important; } }"),
        ["!important"]
    );
    // Quoted, commented, selector and nested custom-property text is not a flag.
    let opaque = r#"/* !important */
.a[data-value="!important"] {
  content: "quote\" !important";
  background: url("x !important");
  --raw: { note: '!important'; actual: red !important };
  --last: next ! important;
}"#;
    assert_eq!(flags(css, opaque), ["! important"]);
    // A flag that is not last is not an important flag.
    assert_eq!(
        flags(css, ".a { color: red !important blue; }"),
        Vec::<String>::new()
    );
}

#[test]
fn preprocessor_blocks_report_flags_at_authored_bytes() {
    let scss = ".a {\n  color: red !important; // !important\n  $gap: 1px !important !default;\n  .b { margin: 0 !important }\n}";
    assert_eq!(
        flags(StyleLanguage::Scss, scss),
        ["!important", "!important", "!important"]
    );
    let less = ".a { .mixin() !important; color: red !important; }";
    assert_eq!(flags(StyleLanguage::Less, less), ["!important"]);
    let sass = ".a\n  color: red !important\n  // margin: 0 !important\n";
    assert_eq!(flags(StyleLanguage::Sass, sass), ["!important"]);
    let stylus = ".a\n  color red !important\n";
    assert_eq!(flags(StyleLanguage::Stylus, stylus), ["!important"]);
    let braced = ".e { margin: 0 !important; }";
    assert_eq!(flags(StyleLanguage::Stylus, braced), ["!important"]);
    // A `//` comment inside a value cannot open a block that hides the flag.
    let commented = ".a { color: red // explanation (\n !important; }";
    assert_eq!(flags(StyleLanguage::Scss, commented), ["!important"]);
}

#[test]
fn an_unbalanced_block_has_no_structure_findings() {
    assert_eq!(
        flags(StyleLanguage::Scss, ".a { color: red !important;"),
        Vec::<String>::new()
    );
}

fn ids(language: StyleLanguage, source: &str) -> Vec<String> {
    findings(Box::new(NoIdSelectors), language, source)
}

#[test]
fn id_selectors_are_top_level_selector_tokens() {
    let css = StyleLanguage::Css;
    // The key compound of each selector, right to left, as before.
    assert_eq!(
        ids(css, "#a, #b .c, .d > #e#f { color: #fff; }"),
        ["#a", "#f", "#e"]
    );
    // A functional pseudo-class is consumed whole; the ID after it is the rule's.
    assert_eq!(
        ids(css, ".a:not(#b) #c, [x] #d { color: red; }"),
        ["#c", "#d"]
    );
    // Pseudo-class arguments, attribute values, comments and colors are not.
    assert_eq!(
        ids(
            css,
            ".a:not(#b)[href=\"#c\"] /* #d */ { background: #eee; }"
        ),
        Vec::<String>::new()
    );
    assert_eq!(
        ids(css, "@media (width > 1px) { #m { color: red; } }"),
        ["#m"]
    );
    assert_eq!(
        ids(css, "@keyframes k { from { opacity: 0; } }"),
        Vec::<String>::new()
    );
    // As before: rules under at-rules the lightningcss lane skipped are not checked.
    assert_eq!(
        ids(css, "@container (width > 1px) { #c { color: red; } }"),
        Vec::<String>::new()
    );
    assert_eq!(
        ids(
            css,
            "@supports (display: grid) { @layer a { #s { color: red; } } }"
        ),
        ["#s"]
    );
    // A block comment separates no compounds; whitespace beside it does.
    assert_eq!(ids(css, "#a/**/.b { color: red; }"), ["#a"]);
    assert_eq!(ids(css, "#a/**/#b { color: red; }"), ["#b", "#a"]);
    assert_eq!(ids(css, "#a /**/ .b { color: red; }"), Vec::<String>::new());
}

#[test]
fn preprocessor_selectors_report_ids_as_written() {
    let scss = ".card {\n  #title { color: red; }\n  &#{$x} { color: blue; }\n  // #note\n}";
    assert_eq!(ids(StyleLanguage::Scss, scss), ["#title"]);
    let less = "#ns { .mixin() { color: red; } }\n.a { #ns.mixin(); }";
    assert_eq!(ids(StyleLanguage::Less, less), ["#ns"]);
    let sass = "#main\n  color: #fff\n  .x\n    width: 1px\n";
    assert_eq!(ids(StyleLanguage::Sass, sass), ["#main"]);
    let stylus = "#main\n  color #fff\n";
    assert_eq!(ids(StyleLanguage::Stylus, stylus), ["#main"]);
    // One-line braced Stylus rules whose markers sit in a string or after an
    // unquoted `url(//…)` are still rules.
    for stylus in [
        "#main {content:\"a;b\"}\n",
        "#main { background: url(http://example.com/a.png) !important }\n",
    ] {
        assert_eq!(ids(StyleLanguage::Stylus, stylus), ["#main"], "{stylus}");
    }
    // An escaped quote in a selector opens no string that hides later braces.
    let escaped = ".quoted\\\"name { color: red; }\n#main { color: red !important; }\n";
    assert_eq!(ids(StyleLanguage::Stylus, escaped), ["#main"]);
    assert_eq!(flags(StyleLanguage::Stylus, escaped), ["!important"]);
    // A line comment in an SCSS selector is masked, so it ends the compound.
    let scss = "#a // note\n.b { color: red; }";
    assert_eq!(ids(StyleLanguage::Scss, scss), Vec::<String>::new());
}

#[test]
fn physical_properties_are_reported_at_their_names_in_every_language() {
    let logical = |language, source| findings(Box::new(PreferLogicalProperties), language, source);
    assert_eq!(
        logical(
            StyleLanguage::Css,
            ".a { MARGIN-LEFT: 1px; margin-inline-start: 1px; right: 0 }"
        ),
        ["MARGIN-LEFT", "right"]
    );
    assert_eq!(
        logical(
            StyleLanguage::Scss,
            ".a { $left: 1px; margin-#{$side}: 1px; padding-right: $left; }"
        ),
        ["padding-right"]
    );
    assert_eq!(
        logical(
            StyleLanguage::Less,
            ".a { @margin-left: 1px; left: @margin-left; }"
        ),
        ["left"]
    );
    assert_eq!(
        logical(StyleLanguage::Sass, ".a\n  border-left-width: 1px\n"),
        ["border-left-width"]
    );
    assert_eq!(
        logical(StyleLanguage::Stylus, ".a\n  margin-right 4px\n"),
        ["margin-right"]
    );
}

#[test]
fn font_faces_without_font_display_are_reported_at_the_keyword() {
    let display = |language, source| findings(Box::new(RequireFontDisplay), language, source);
    let css =
        "@font-face { font-family: A; src: url(a.woff2); }\n@FONT-FACE { font-display: swap; }";
    assert_eq!(display(StyleLanguage::Css, css), ["@font-face"]);
    let nested = "@media print { @font-face { font-family: B; } }";
    assert_eq!(display(StyleLanguage::Css, nested), ["@font-face"]);
    assert_eq!(
        display(
            StyleLanguage::Scss,
            "@font-face {\n  font-family: $f;\n  font-display: swap;\n}"
        ),
        Vec::<String>::new()
    );
    assert_eq!(
        display(StyleLanguage::Sass, "@font-face\n  font-family: A\n"),
        ["@font-face"]
    );
    assert_eq!(
        display(StyleLanguage::Stylus, "@font-face\n  font-family A\n"),
        ["@font-face"]
    );
}

#[test]
fn declarations_keep_the_scope_the_lightningcss_lane_checked() {
    let logical = |source| {
        findings(
            Box::new(PreferLogicalProperties),
            StyleLanguage::Css,
            source,
        )
    };
    // Keyframes, @font-face and @container blocks were not checked.
    assert_eq!(
        logical("@keyframes k { from { left: 0; } }\n@container (width > 1px) { .a { left: 0; } }"),
        Vec::<String>::new()
    );
    assert_eq!(
        logical("@media print { .a { .b { right: 0; } } }"),
        ["right"]
    );
    let display = |source| findings(Box::new(RequireFontDisplay), StyleLanguage::Css, source);
    assert_eq!(
        display("@container (width > 1px) { @font-face { font-family: A; } }"),
        Vec::<String>::new()
    );
}
