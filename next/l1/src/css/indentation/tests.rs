use super::CssIndentLines;

fn check(source: &str, expected: &[(&str, bool)]) {
    let mut lines = CssIndentLines::new(source);
    for expected in expected {
        let line = lines.next().unwrap();
        assert_eq!((line.text(), line.is_token_continuation()), *expected);
    }
    assert!(lines.next().is_none());
}

#[test]
fn strings_inside_nested_blocks_are_visible_to_the_flat_token_stream() {
    check(
        "a {\n  content: fn([\"x\\\ny\"]);\n}\n",
        &[
            ("a {", false),
            ("  content: fn([\"x\\", false),
            ("y\"]);", true),
            ("}", false),
        ],
    );
}

#[test]
fn closing_a_block_does_not_hide_the_next_rules_string() {
    check(
        "a {}\nb { x: \"a\\\nb\"; }\nc {}",
        &[
            ("a {}", false),
            ("b { x: \"a\\", false),
            ("b\"; }", true),
            ("c {}", false),
        ],
    );
}

#[test]
fn comments_and_urls_do_not_create_fake_quoted_strings() {
    check(
        "/* \"`\\\ncomment */\na { x: url(http://x/\"`); }\np { color: red; }\n",
        &[
            ("/* \"`\\", false),
            ("comment */", false),
            ("a { x: url(http://x/\"`); }", false),
            ("p { color: red; }", false),
        ],
    );
}

#[test]
fn escaped_newline_and_hexadecimal_newline_belong_to_the_quoted_token() {
    for source in ["a { x: \"a\\\nb\"; }", "a { x: \"a\\62\nc\"; }"] {
        let (first, second) = source.split_once('\n').unwrap();
        check(source, &[(first, false), (second, true)]);
    }
}

#[test]
fn crlf_and_lone_cr_are_single_physical_line_boundaries() {
    for source in ["a { x: \"a\\\r\nb\"; }", "a { x: \"a\\\rb\"; }"] {
        let first = "a { x: \"a\\";
        check(source, &[(first, false), ("b\"; }", true)]);
    }
}

#[test]
fn hexadecimal_identifier_continuations_keep_their_token_boundary() {
    check(
        ".\\000061\nb { color: red; }\n",
        &[(".\\000061", false), ("b { color: red; }", true)],
    );
}

#[test]
fn eof_strings_bad_strings_closing_tokens_and_unicode_offsets_are_bounded() {
    check("a { x: \"x\\\ny", &[("a { x: \"x\\", false), ("y", true)]);
    check("\"a\nb", &[("\"a", false), ("b", false)]);
    check("}\n]\n)", &[("}", false), ("]", false), (")", false)]);
    check(
        ".é { x: \"🦀\\\nあ\"; }\np {}",
        &[
            (".é { x: \"🦀\\", false),
            ("あ\"; }", true),
            ("p {}", false),
        ],
    );
    check("", &[]);
    check("\n", &[("", false)]);
}
