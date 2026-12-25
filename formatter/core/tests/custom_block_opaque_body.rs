//! A custom block body is a payload the SFC parser hands to a loader byte for
//! byte: the formatter only drops its blank edge lines. Rebasing the body by
//! its shared indentation rewrote that payload in real projects (indented
//! Markdown, JSON and YAML blocks), and re-ending its lines rewrote a CRLF
//! YAML route block under the default LF layout.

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

const OPAQUE_INPUT: &str = include_str!(
    "../../../tests/_fixtures/differential/formatter/sfc-custom-block-opaque-body/App.vue.txt"
);
const OPAQUE_EXPECTED: &str = include_str!(
    "../../../tests/_fixtures/differential/formatter/sfc-custom-block-opaque-body/reference.expected.txt"
);
const CRLF_INPUT: &str = include_str!(
    "../../../tests/_fixtures/differential/formatter/sfc-custom-block-crlf-body/App.vue.txt"
);
const CRLF_EXPECTED: &str = include_str!(
    "../../../tests/_fixtures/differential/formatter/sfc-custom-block-crlf-body/reference.expected.txt"
);

#[test]
fn indented_custom_block_payloads_keep_every_line() {
    assert_formats(OPAQUE_INPUT, OPAQUE_EXPECTED, &FormatOptions::default());
    assert_formats(
        OPAQUE_INPUT,
        OPAQUE_EXPECTED,
        &FormatOptions::from_preset(FormatPreset::Prettier),
    );
}

#[test]
fn crlf_custom_block_payload_keeps_its_terminators() {
    assert_formats(CRLF_INPUT, CRLF_EXPECTED, &FormatOptions::default());
    // The layout's own terminators follow the option; the payload's do not.
    let crlf = FormatOptions {
        end_of_line: EndOfLine::Crlf,
        ..FormatOptions::default()
    };
    assert_formats(CRLF_INPUT, CRLF_INPUT, &crlf);
    let auto = FormatOptions {
        end_of_line: EndOfLine::Auto,
        ..FormatOptions::default()
    };
    assert_formats(CRLF_INPUT, CRLF_INPUT, &auto);
}

#[test]
fn only_blank_edge_lines_leave_the_payload() {
    let source = concat!(
        "<i18n>\n",
        "\n",
        "  'Normal usage':\n",
        "    zh-CN: default \n",
        "  Five columns:\n",
        "    zh-CN: five\n",
        "\t\n",
        "  </i18n>\n",
    );
    let expected = concat!(
        "<i18n>\n",
        "  'Normal usage':\n",
        "    zh-CN: default \n",
        "  Five columns:\n",
        "    zh-CN: five\n",
        "</i18n>\n",
    );
    assert_formats(source, expected, &FormatOptions::default());
}
