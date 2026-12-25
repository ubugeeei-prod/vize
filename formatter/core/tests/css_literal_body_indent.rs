use lightningcss::stylesheet::{ParserOptions, PrinterOptions, StyleSheet};
use vize_formatter::{EndOfLine, FormatOptions, format_sfc};

const SOURCE: &str = "<style>\na {\n  content: \"a\\\nb\";\n}\n</style>\n";
const EXPECTED: &str = "<style>\n  a {\n    content: \"a\\\nb\";\n  }\n</style>\n";

fn check(source: &str, expected: &str, options: &FormatOptions) {
    let first = format_sfc(source, options).unwrap();
    assert_eq!(
        (first.code.as_str(), first.changed),
        (expected, source != expected)
    );
    let second = format_sfc(&first.code, options).unwrap();
    assert_eq!((second.code.as_str(), second.changed), (expected, false));
    let third = format_sfc(&second.code, options).unwrap();
    assert_eq!((third.code.as_str(), third.changed), (expected, false));
}

fn indented() -> FormatOptions {
    FormatOptions {
        vue_indent_script_and_style: true,
        ..FormatOptions::default()
    }
}

fn minified_body(source: &str) -> vize_shared_lib::String {
    let (_, rest) = source.split_once('>').unwrap();
    let (body, _) = rest.rsplit_once("</style>").unwrap();
    StyleSheet::parse(body, ParserOptions::default())
        .unwrap()
        .to_css(PrinterOptions {
            minify: true,
            ..PrinterOptions::default()
        })
        .unwrap()
        .code
        .into()
}

#[test]
fn escaped_newline_value_keeps_its_authored_continuation_bytes() {
    check(SOURCE, EXPECTED, &indented());
    let formatted = format_sfc(SOURCE, &indented()).unwrap().code;
    assert_eq!(minified_body(SOURCE).as_str(), "a{content:\"ab\"}");
    assert_eq!(minified_body(&formatted).as_str(), "a{content:\"ab\"}");
}

#[test]
fn quote_backticks_do_not_own_the_following_declaration_or_rule() {
    check(
        "<style>\na {\n  content: \"`a\\\nb\";\n  color: red;\n}\np {\n  color: blue;\n}\n</style>\n",
        "<style>\n  a {\n    content: \"`a\\\nb\";\n    color: red;\n  }\n  p {\n    color: blue;\n  }\n</style>\n",
        &indented(),
    );
}

#[test]
fn already_indented_code_rebases_program_lines_without_rebasing_strings() {
    check(EXPECTED, EXPECTED, &indented());
}

#[test]
fn preserved_comments_rebase_code_without_rebasing_continued_values() {
    let source = "<style>\n  a {\n    /* preserved ` */\n    content: \"a\\\nb\";\n  }\n</style>\n";
    check(source, source, &indented());
}

#[test]
fn authored_multiline_custom_values_keep_their_relative_indentation() {
    for source in [
        "<style>\n  a {\n    --value: first\n      second;\n  }\n</style>\n",
        "<style>\n  a {\n    --value: {\n      color: red;\n    };\n  }\n</style>\n",
        "<style>\n  a {\n    --value: f(\n      first,\n      second\n    );\n  }\n</style>\n",
    ] {
        check(source, source, &indented());
    }
}

#[test]
fn declined_css_keeps_literal_bytes_with_either_indentation_option() {
    let depth = vize_ir_l1::css::nesting::MAX_CSS_NESTING_DEPTH + 1;
    let opening = "(".repeat(depth);
    let closing = ")".repeat(depth);
    let source = vize_shared_lib::cstr!(
        "<style>\n  a {{\n    content: \"a\\\n    b\";\n    --deep: {opening}0{closing};\n  }}\n</style>\n"
    );
    let expected = vize_shared_lib::cstr!(
        "<style>\na {{\n  content: \"a\\\n    b\";\n  --deep: {opening}0{closing};\n}}\n</style>\n"
    );
    check(&source, &source, &indented());
    check(&source, &expected, &FormatOptions::default());
}

#[test]
fn indentation_disabled_keeps_the_same_literal_value_and_fixed_point() {
    check(SOURCE, SOURCE, &FormatOptions::default());
}

#[test]
fn css_and_postcss_languages_use_the_same_token_ownership() {
    for lang in ["css", "postcss"] {
        let opening = vize_shared_lib::cstr!("<style lang=\"{lang}\">");
        let source = SOURCE.replacen("<style>", &opening, 1);
        let expected = EXPECTED.replacen("<style>", &opening, 1);
        check(&source, &expected, &indented());
    }
}

#[test]
fn literal_continuations_keep_crlf_and_lone_cr_layouts() {
    for (ending, configured) in [("\r\n", EndOfLine::Crlf), ("\r", EndOfLine::Cr)] {
        let source = SOURCE.replace('\n', ending);
        let expected = EXPECTED.replace('\n', ending);
        let options = FormatOptions {
            end_of_line: configured,
            ..indented()
        };
        check(&source, &expected, &options);
    }
}

#[test]
fn tabs_and_authored_continuation_spaces_stay_inside_the_string() {
    check(
        "<style>\na {\n  content: \"a\\\n  b\";\n}\n</style>\n",
        "<style>\n\ta {\n\t\tcontent: \"a\\\n  b\";\n\t}\n</style>\n",
        &FormatOptions {
            use_tabs: true,
            ..indented()
        },
    );
}
