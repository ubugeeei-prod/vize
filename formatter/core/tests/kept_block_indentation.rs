//! A script or style body the formatter keeps as written is rebased to
//! column zero by the indentation its lines share, and its lines end as the
//! layout does. Trimming the body used to dedent its first line alone, which
//! re-nests indentation-based languages (Sass, Stylus), and left the source's
//! line endings inside a file laid out with another one. A custom block body
//! is an opaque payload instead: it keeps every line's indentation and
//! terminator, and only loses its blank edge lines.

use vize_formatter::{EndOfLine, FormatOptions, FormatPreset, format_sfc};

fn assert_formats(source: &str, expected: &str, options: &FormatOptions) {
    let mut current: vize_shared_lib::String = source.into();
    for pass in 0..3 {
        let result = format_sfc(&current, options).unwrap();
        assert_eq!(result.code.as_str(), expected, "pass {pass}");
        assert_eq!(result.changed, current.as_str() != expected, "pass {pass}");
        current = result.code;
    }
}

const INPUT: &str = include_str!(
    "../../../tests/_fixtures/differential/formatter/sfc-kept-body-shared-indent/App.vue.txt"
);
const EXPECTED: &str = include_str!(
    "../../../tests/_fixtures/differential/formatter/sfc-kept-body-shared-indent/reference.expected.txt"
);

#[test]
fn kept_bodies_keep_their_relative_indentation() {
    assert_formats(INPUT, EXPECTED, &FormatOptions::default());
}

/// The fixture's custom block body, which keeps the source's terminators.
const I18N_BODY: &str = "  en:\n    hello: Hello\n  ja:\n    hello: World";

/// [`EXPECTED`] laid out with `layout`, its custom block body ending its
/// lines with `body`.
fn expected_with(layout: &str, body: &str) -> std::string::String {
    let (head, tail) = EXPECTED.split_once(I18N_BODY).unwrap();
    [
        head.replace('\n', layout),
        I18N_BODY.replace('\n', body),
        tail.replace('\n', layout),
    ]
    .concat()
}

#[test]
fn kept_bodies_end_their_lines_as_the_layout_does() {
    let crlf = FormatOptions {
        end_of_line: EndOfLine::Crlf,
        ..FormatOptions::default()
    };
    let crlf_input = INPUT.replace('\n', "\r\n");
    let crlf_expected = expected_with("\r\n", "\r\n");
    // An explicit ending wins over the source's, in both directions, except
    // inside the custom block body.
    assert_formats(INPUT, &expected_with("\r\n", "\n"), &crlf);
    assert_formats(&crlf_input, &crlf_expected, &crlf);
    let lf_from_crlf = expected_with("\n", "\r\n");
    assert_formats(&crlf_input, &lf_from_crlf, &FormatOptions::default());
    // A body already at column zero is not rebased, and still converted.
    assert_formats(&crlf_expected, &lf_from_crlf, &FormatOptions::default());
    assert_formats(EXPECTED, &expected_with("\r\n", "\n"), &crlf);
    let auto = FormatOptions {
        end_of_line: EndOfLine::Auto,
        ..FormatOptions::default()
    };
    assert_formats(&crlf_input, &crlf_expected, &auto);
    assert_formats(INPUT, EXPECTED, &auto);
}

#[test]
fn indented_sass_and_stylus_bodies_keep_their_nesting() {
    let source = concat!(
        "<style lang=\"sass\">\n",
        "  .a\n",
        "    color: red\n",
        "  .b\n",
        "    color: blue\n",
        "</style>\n",
        "\n",
        "<style lang=\"stylus\">\n",
        "  .a\n",
        "    color red\n",
        "  .b\n",
        "    color blue\n",
        "</style>\n",
    );
    let expected = concat!(
        "<style lang=\"sass\">\n",
        ".a\n",
        "  color: red\n",
        ".b\n",
        "  color: blue\n",
        "</style>\n",
        "\n",
        "<style lang=\"stylus\">\n",
        ".a\n",
        "  color red\n",
        ".b\n",
        "  color blue\n",
        "</style>\n",
    );
    assert_formats(source, expected, &FormatOptions::default());
    assert_formats(
        source,
        expected,
        &FormatOptions::from_preset(FormatPreset::Prettier),
    );
}

#[test]
fn indented_custom_block_bodies_stay_as_written() {
    let source = concat!(
        "<i18n lang=\"yaml\">\n",
        "  en:\n",
        "    hello: Hello\n",
        "  ja:\n",
        "    hello: World\n",
        "</i18n>\n",
        "\n",
        "<docs>\n",
        "    indented code\n",
        "\n",
        "paragraph\n",
        "</docs>\n",
    );
    assert_formats(source, source, &FormatOptions::default());
    assert_formats(
        source,
        source,
        &FormatOptions::from_preset(FormatPreset::Prettier),
    );
}

#[test]
fn indented_script_body_in_another_language_keeps_its_nesting() {
    let source = concat!(
        "<script lang=\"coffee\">\n",
        "  x = 1\n",
        "  if x\n",
        "    y = 2\n",
        "</script>\n",
    );
    let expected = concat!(
        "<script lang=\"coffee\">\n",
        "x = 1\n",
        "if x\n",
        "  y = 2\n",
        "</script>\n",
    );
    assert_formats(source, expected, &FormatOptions::default());
}

#[test]
fn indented_scss_and_less_bodies_stay_aligned_without_reindenting() {
    let source = concat!(
        "<style lang=\"scss\">\n",
        "  @import \"./colors\";\n",
        "\n",
        "  .a {\n",
        "    color: red;\n",
        "  }\n",
        "</style>\n",
        "\n",
        "<style lang=\"less\">\n",
        "\t.b {\n",
        "\t\tcolor: blue;\n",
        "\t}\n",
        "</style>\n",
    );
    let expected = concat!(
        "<style lang=\"scss\">\n",
        "@import \"./colors\";\n",
        "\n",
        ".a {\n",
        "  color: red;\n",
        "}\n",
        "</style>\n",
        "\n",
        "<style lang=\"less\">\n",
        ".b {\n",
        "\tcolor: blue;\n",
        "}\n",
        "</style>\n",
    );
    assert_formats(source, expected, &FormatOptions::default());
}

#[test]
fn a_backtick_in_a_style_body_does_not_stop_the_rebase() {
    let source = concat!(
        "<style lang=\"stylus\">\n",
        "  // the ` character\n",
        "  .a\n",
        "    color red\n",
        "  .b\n",
        "    color blue\n",
        "</style>\n",
    );
    let expected = concat!(
        "<style lang=\"stylus\">\n",
        "// the ` character\n",
        ".a\n",
        "  color red\n",
        ".b\n",
        "  color blue\n",
        "</style>\n",
    );
    assert_formats(source, expected, &FormatOptions::default());
}

#[test]
fn a_shallower_later_line_bounds_the_rebase() {
    let source = concat!(
        "<style lang=\"stylus\">\n",
        "\n",
        "    .a\n",
        "      color red\n",
        "  .b\n",
        "    color blue\n",
        "\n",
        "</style>\n",
        "\n",
        "<docs>   on the tag line\n",
        "  next\n",
        "</docs>\n",
    );
    let expected = concat!(
        "<style lang=\"stylus\">\n",
        "  .a\n",
        "    color red\n",
        ".b\n",
        "  color blue\n",
        "</style>\n",
        "\n",
        "<docs>\n",
        "   on the tag line\n",
        "  next\n",
        "</docs>\n",
    );
    assert_formats(source, expected, &FormatOptions::default());
}
