//! The gap between two statements of a style block follows the source: one
//! authored blank line stays one, and none adds none. The CSS printer sets a
//! statement at-rule such as `@apply` or `@tailwind` apart from its neighbours
//! with blank lines of its own, which used to reach the output.

use vize_formatter::{FormatOptions, FormatPreset, format_sfc, format_style};

#[track_caller]
fn assert_formats(source: &str, expected: &str) {
    for options in [
        FormatOptions::default(),
        FormatOptions::from_preset(FormatPreset::Prettier),
    ] {
        let first = format_style(source, &options).unwrap();
        assert_eq!(first.as_str(), expected, "pass 1");
        let second = format_style(&first, &options).unwrap();
        assert_eq!(second.as_str(), expected, "pass 2");
    }
}

#[test]
fn statement_at_rules_inside_a_rule_stay_next_to_its_declarations() {
    let expected = ".btn {\n  @apply px-4 py-2;\n  color: red;\n  background: blue;\n  @apply mt-2;\n  margin: 0;\n}\n";
    assert_formats(expected, expected);
    assert_formats(
        ".btn{@apply px-4 py-2;color:red;background:blue;@apply mt-2;margin:0}",
        expected,
    );
}

#[test]
fn statement_at_rules_inside_one_of_several_rules_stay_adjacent() {
    let expected = ".btn {\n  color: red;\n  @apply px-4 py-2;\n}\n.card {\n  @apply rounded;\n  &:hover {\n    @apply shadow;\n    color: red;\n  }\n}\n";
    assert_formats(expected, expected);
}

#[test]
fn top_level_statement_at_rules_stay_adjacent() {
    let directives = "@tailwind base;\n@tailwind components;\n@tailwind utilities;\n";
    assert_formats(directives, directives);
    let imports = "@import \"a.css\";\n@import \"b.css\";\n.x {\n  y: z;\n}\n";
    assert_formats(imports, imports);
    assert_formats(
        "@config \"./tailwind.config.js\";\n@plugin \"x\";\n.a{b:c}\n@source \"../x\";",
        "@config \"./tailwind.config.js\";\n@plugin \"x\";\n.a {\n  b: c;\n}\n@source \"../x\";\n",
    );
}

#[test]
fn an_authored_blank_line_between_statements_stays_one_blank_line() {
    let in_rule =
        ".btn {\n  @apply px-4 py-2;\n\n  color: red;\n  @apply mt-2;\n\n  margin: 0;\n}\n";
    assert_formats(in_rule, in_rule);
    assert_formats(
        ".btn {\n  @apply px-4 py-2;\n\n\n\n  color: red;\n  @apply mt-2;\n\n  margin: 0;\n}\n",
        in_rule,
    );
    let top_level = "@import \"a.css\";\n\n@import \"b.css\";\n@tailwind base;\n\n@tailwind components;\n.x {\n  y: z;\n}\n";
    assert_formats(top_level, top_level);
}

#[test]
fn an_authored_blank_line_around_a_nested_rule_stays() {
    let nested = ".a {\n  color: red;\n\n  & h3 {\n    margin: 0;\n  }\n\n  padding: 0;\n  &:hover {\n    color: blue;\n  }\n}\n";
    assert_formats(nested, nested);
    let after_import = "@import \"./shared.css\";\n\n.a {\n  b: c;\n}\n.d {\n  e: f;\n}\n";
    assert_formats(after_import, after_import);
}

#[test]
fn a_nested_at_rule_written_on_one_line_gets_no_blank_line() {
    assert_formats(
        ".x{&[open]{opacity:1;@starting-style{opacity:0}}}",
        ".x {\n  &[open] {\n    opacity: 1;\n    @starting-style {\n      opacity: 0;\n    }\n  }\n}\n",
    );
    assert_formats(
        "@import \"./shared.css\";\n.local { color: red; }",
        "@import \"./shared.css\";\n.local {\n  color: red;\n}\n",
    );
}

const INPUT: &str = include_str!(
    "../../../tests/_fixtures/differential/formatter/sfc-css-statement-gaps/App.vue.txt"
);
const EXPECTED: &str = include_str!(
    "../../../tests/_fixtures/differential/formatter/sfc-css-statement-gaps/reference.expected.txt"
);

#[test]
fn style_block_keeps_authored_statement_gaps() {
    let options = FormatOptions::default();
    let mut current: vize_shared_lib::String = INPUT.into();
    for pass in 0..3 {
        let result = format_sfc(&current, &options).unwrap();
        assert_eq!(result.code.as_str(), EXPECTED, "pass {pass}");
        assert_eq!(result.changed, current.as_str() != EXPECTED, "pass {pass}");
        current = result.code;
    }
}
