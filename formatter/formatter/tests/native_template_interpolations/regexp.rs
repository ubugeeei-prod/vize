//! Complete selected output from genuine retained regexp observations.

use super::{format, operands, preservation::assert_preserved, selected};
use vize_formatter::native_doc::{LineEnding, PrintOptions};
use vize_shared_lib::Allocator;

#[test]
fn selected_regexp_literals_preserve_complete_outputs_and_all_former_refusal_inputs() {
    for (content, body) in [
        ("/x/", "/x/"),
        (r"/a\/b/ig", r"/a\/b/ig"),
        ("&#47;x&#47;ig", "&#47;x&#47;ig"),
        ("/*原*/ [a,/x/]", "/*原*/ [ a, /x/ ]"),
        ("/*原*/ 1n,/x/ ", "/*原*/ 1n, /x/"),
        ("/*keep*/ {a:/x/} ", "/*keep*/ { a: /x/ }"),
        ("/*原*/ a,/x/", "/*原*/ a, /x/"),
        ("a / /x/", "a / /x/"),
    ] {
        for script in ["", "<script setup lang=ts>let a=1</script>"] {
            let source = format!(
                "<!--前--><template><!--keep--><p>{{{{{content}}}}}</p></template>{script}"
            );
            let options = PrintOptions {
                width: 200,
                ..Default::default()
            };
            let output = format(&source, options);
            assert_eq!(output, format!("<!--keep--><p>{{{{ {body} }}}}</p>"));
            assert_eq!(
                format(&format!("<template>{output}</template>{script}"), options),
                output
            );
        }
        assert_preserved(content);
    }
}

#[test]
fn selected_regexp_atoms_keep_all_widths_line_endings_and_source_escapes() {
    for ending in [LineEnding::Lf, LineEnding::CrLf] {
        let newline = if ending == LineEnding::Lf {
            "\n"
        } else {
            "\r\n"
        };
        for width in [0, 1, 7, 80, 200] {
            let options = PrintOptions {
                width,
                line_ending: ending,
                ..Default::default()
            };
            let expected = if width < 80 {
                format!("<p>{{{{{newline}    /a\\/b/ig{newline}  }}}}</p>")
            } else {
                "<p>{{ /a\\/b/ig }}</p>".to_owned()
            };
            assert_eq!(
                format(r"<template><p>{{/a\/b/ig}}</p></template>", options),
                expected
            );
            assert_eq!(
                format(&format!("<template>{expected}</template>"), options),
                expected
            );
        }
    }
}

#[test]
fn original_complete_regexp_refusal_inputs_now_keep_both_original_operand_trees() {
    for (source, expected) in [
        (
            "<template>{{[a,,]}}<p>{{/*原*/ [a,/x/]}}</p></template>",
            "{{ [ a, , ] }}<p>{{ /*原*/ [ a, /x/ ] }}</p>",
        ),
        (
            "<template>{{1n}}<p>{{/*原*/ 1n,/x/ }}</p></template>",
            "{{ 1n }}<p>{{ /*原*/ 1n, /x/ }}</p>",
        ),
        (
            "<template>{{{safe:a} }}<p>{{/*keep*/ {a:/x/} }}</p></template>",
            "{{ { safe: a } }}<p>{{ /*keep*/ { a: /x/ } }}</p>",
        ),
        (
            "<template>{{a,b}}<p>{{/*原*/ a,/x/}}</p></template>",
            "{{ a, b }}<p>{{ /*原*/ a, /x/ }}</p>",
        ),
    ] {
        for script in ["", "<script setup lang=ts>let a=1</script>"] {
            let source = format!("{source}{script}");
            let arena = Allocator::default();
            let original = selected(&arena, &source);
            let original_operands = operands(&original);
            let expected_syntax = original_operands
                .iter()
                .map(|operand| {
                    let syntax = operand.syntax();
                    super::preservation::fingerprint(syntax, syntax.expression().unwrap())
                })
                .collect::<std::vec::Vec<_>>();
            let options = PrintOptions {
                width: 200,
                ..Default::default()
            };
            let output = format(&source, options);
            assert_eq!(output, expected);
            let replay_source = format!("<template>{output}</template>{script}");
            let replay_arena = Allocator::default();
            let replay = selected(&replay_arena, &replay_source);
            assert_eq!(
                operands(&replay)
                    .iter()
                    .map(|operand| {
                        let syntax = operand.syntax();
                        super::preservation::fingerprint(syntax, syntax.expression().unwrap())
                    })
                    .collect::<std::vec::Vec<_>>(),
                expected_syntax
            );
            assert_eq!(format(&replay_source, options), output);
        }
    }
}
