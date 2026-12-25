//! Original RegExp tokens, pattern text and flags across an independent reparse.

use super::{format, preservation::assert_preserved, retained};
use oxc_ast::ast::Expression;
use vize_formatter::native_doc::{
    ExpressionRefusal, LineEnding, PrintOptions, expression_document, print,
};
use vize_ir_l1::embed::Lang;
use vize_shared_lib::{Allocator, SourceRoot, Span};

#[test]
fn regexp_tokens_keep_pattern_escapes_character_classes_unicode_and_authored_flag_order() {
    for source in [
        "/x/",
        "/a/ig",
        "/a/gi",
        r"/a\/b/g",
        r"/[\/\\]/g",
        r"/\p{L}+/u",
        r"/(?<=a)b/d",
        "/[日本]/u",
        r"/\}\}/",
        "/a/v",
        "/a/y",
        "/a/ms",
        "/*before*/ /x/ /*after*/",
    ] {
        for lang in [Lang::Js, Lang::Ts] {
            for width in [0, 1, 80, 200] {
                let options = PrintOptions {
                    width,
                    ..Default::default()
                };
                assert_eq!(format(source, lang, false, options), source);
            }
        }
        assert_preserved(source, false);
    }
}

#[test]
fn regexp_entities_and_comments_retain_complete_authored_tokens_including_the_slashes() {
    for source in [
        "&#47;x&#47;ig",
        "&#47;a&#92;&#47;b&#47;g",
        "/a&amp;b/i",
        "&#47;&#91;x&#93;&#47;u",
        "/*c*/ &#47;x&#47;g /*d*/",
    ] {
        for lang in [Lang::Js, Lang::Ts] {
            assert_eq!(format(source, lang, true, Default::default()), source);
        }
        assert_preserved(source, true);
    }
}

#[test]
fn former_regexp_refusals_and_division_contexts_keep_full_expression_semantics() {
    for (source, expected) in [
        ("/*kept*/ a,/x/", "/*kept*/ a, /x/"),
        ("/*kept*/ 1n + /x/", "/*kept*/ 1n + /x/"),
        ("a / /x/", "a / /x/"),
        ("/x/.test(a)", "/x/ . test ( a )"),
        ("f(/x/,/y/g)", "f ( /x/, /y/g )"),
    ] {
        assert_eq!(
            format(
                source,
                Lang::Js,
                false,
                PrintOptions {
                    width: 200,
                    ..Default::default()
                }
            ),
            expected
        );
        assert_preserved(source, false);
    }
}

#[test]
fn nonzero_regexp_documents_keep_original_raw_pattern_comment_and_decode_map_storage() {
    let arena = Allocator::default();
    let content = "/*c*/ &#47;a&#92;&#47;b&#47;ig";
    let source = format!("é {content} tail");
    let span = Span::new(3, (3 + content.len()) as u32);
    let original = retained(&arena, &source, span, Lang::Ts, true);
    let Expression::RegExpLiteral(literal) = original.expression().unwrap() else {
        panic!("original RegExp")
    };
    let raw = literal.raw.as_ref().unwrap().as_str().as_ptr();
    let pattern = literal.regex.pattern.text.as_str().as_ptr();
    let flags = literal.regex.flags;
    let map = original.source().decode_map().unwrap().segments().as_ptr();
    let comment = original.comments().next().unwrap().text().unwrap().as_ptr();
    let root = SourceRoot::new(&source).unwrap();
    let document = expression_document(
        &original,
        root.block(&source[3..span.end as usize], 3).unwrap(),
        &arena,
    )
    .unwrap();
    assert_eq!(print(document.document(), &Default::default()), content);
    assert!(core::ptr::eq(document.original(), &original));
    assert_eq!(literal.raw.as_ref().unwrap().as_str().as_ptr(), raw);
    assert_eq!(literal.regex.pattern.text.as_str().as_ptr(), pattern);
    assert_eq!(literal.regex.flags, flags);
    // The compiler-profile observation retains pattern text, without a second
    // regular-expression-language parse or generated replacement tree.
    assert!(literal.regex.pattern.pattern.is_none());
    assert_eq!(
        original.source().decode_map().unwrap().segments().as_ptr(),
        map
    );
    assert_eq!(
        original.comments().next().unwrap().text().unwrap().as_ptr(),
        comment
    );
    let foreign = source.clone();
    for wrong in [
        SourceRoot::new(&foreign).unwrap().whole_block(),
        root.block(&source[3..4], 3).unwrap(),
    ] {
        assert!(matches!(
            expression_document(&original, wrong, &arena),
            Err(ExpressionRefusal::SourceMismatch { .. })
        ));
    }
}

#[test]
fn regexp_descendants_keep_the_independent_document_depth_limit_and_original_holes() {
    let source = format!("{}/x/", "!".repeat(16));
    assert_preserved(&source, false);
    let source = format!("{}/x/", "!".repeat(17));
    let arena = Allocator::default();
    let original = retained(
        &arena,
        &source,
        Span::new(0, source.len() as u32),
        Lang::Js,
        false,
    );
    assert_eq!(original.hole(), None);
    assert!(matches!(
        expression_document(
            &original,
            SourceRoot::new(&source).unwrap().whole_block(),
            &arena
        ),
        Err(ExpressionRefusal::DepthLimit { .. })
    ));
    for source in ["/unterminated", "/x/gg", "/x/uv"] {
        let arena = Allocator::default();
        let original = retained(
            &arena,
            source,
            Span::new(0, source.len() as u32),
            Lang::Js,
            false,
        );
        let hole = original.hole();
        let diagnostics = original.diagnostics().count();
        assert!(hole.is_some(), "{source}");
        assert!(
            expression_document(
                &original,
                SourceRoot::new(source).unwrap().whole_block(),
                &arena
            )
            .is_err()
        );
        assert_eq!(original.hole(), hole);
        assert_eq!(original.diagnostics().count(), diagnostics);
    }
    for ending in [LineEnding::Lf, LineEnding::CrLf] {
        let options = PrintOptions {
            width: 0,
            line_ending: ending,
            ..Default::default()
        };
        let output = format("a+/x/", Lang::Js, false, options);
        assert_eq!(
            output,
            if ending == LineEnding::Lf {
                "a +\n  /x/"
            } else {
                "a +\r\n  /x/"
            }
        );
        assert_eq!(format(&output, Lang::Js, false, options), output);
    }
}
