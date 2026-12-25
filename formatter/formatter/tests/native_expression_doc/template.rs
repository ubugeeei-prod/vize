//! Template raw/cooked data and children survive an independent real reparse.

use super::{format, preservation::assert_preserved, retained};
use oxc_ast::ast::Expression;
use vize_formatter::native_doc::{
    ExpressionRefusal, LineEnding, PrintOptions, expression_document, print,
};
use vize_ir_l1::embed::Lang;
use vize_shared_lib::{Allocator, SourceRoot, Span};

#[test]
fn template_quasis_escapes_empty_parts_and_original_substitutions_have_complete_outputs() {
    for (source, expected) in [
        ("``", "``"),
        (r"`plain // /* \${not`", r"`plain // /* \${not`"),
        (
            r"`日本 \` \${raw} \\ \n \uD800`",
            r"`日本 \` \${raw} \\ \n \uD800`",
        ),
        ("`${ a }`", "`${a}`"),
        ("`${a}${ b }`", "`${a}${b}`"),
        ("`a${b+c}d${true&&null}e`", "`a${b + c}d${true && null}e`"),
        ("`a${/*before*/a/*after*/}z`", "`a${/*before*/a/*after*/}z`"),
        ("`a${a //tail\r\n}z`", "`a${a //tail\r\n}z`"),
        ("`a${`b${c+d}e`}f`", "`a${`b${c + d}e`}f`"),
        ("`a\r\nb\rc\nd${a+b}e`", "`a\r\nb\rc\nd${a + b}e`"),
    ] {
        for lang in [Lang::Js, Lang::Ts] {
            for ending in [LineEnding::Lf, LineEnding::CrLf] {
                let options = PrintOptions {
                    width: 200,
                    line_ending: ending,
                    ..Default::default()
                };
                let output = format(source, lang, false, options);
                assert_eq!(output, expected, "{source}");
                assert_eq!(format(&output, lang, false, options), output);
            }
        }
        assert_preserved(source, false);
    }
}

#[test]
fn mapped_delimiters_quasis_and_substitution_comments_keep_their_authored_spellings() {
    for (source, expected) in [
        (
            "&#96;a&#36;&#123;b&#43;c&#125;z&#96;",
            "&#96;a&#36;&#123;b &#43; c&#125;z&#96;",
        ),
        ("`a&amp;b${ x&#32;+&#9;y }z`", "`a&amp;b${x&#32;+&#9;y}z`"),
        ("`a${&#47;*x*&#47;b}z`", "`a${&#47;*x*&#47;b}z`"),
        ("`a${b\n&#43;c}z`", "`a${b\n&#43;\n  c}z`"),
        ("`a${&#39;x&#39;}z`", "`a${&#39;x&#39;}z`"),
    ] {
        for lang in [Lang::Js, Lang::Ts] {
            assert_eq!(
                format(
                    source,
                    lang,
                    true,
                    PrintOptions {
                        width: 200,
                        ..Default::default()
                    }
                ),
                expected
            );
        }
        assert_preserved(source, true);
    }
}

#[test]
fn narrow_template_substitutions_use_existing_expression_breaks_without_changing_raw_newlines() {
    for ending in [LineEnding::Lf, LineEnding::CrLf] {
        let newline = if ending == LineEnding::Lf {
            "\n"
        } else {
            "\r\n"
        };
        let options = PrintOptions {
            width: 0,
            line_ending: ending,
            ..Default::default()
        };
        let source = "`raw\r\n${left+right}tail`";
        assert_eq!(
            format(source, Lang::Js, false, options),
            format!("`raw\r\n${{left +{newline}  right}}tail`")
        );
        let output = format(source, Lang::Js, false, options);
        assert_eq!(format(&output, Lang::Js, false, options), output);
    }
}

#[test]
fn template_documents_borrow_the_same_nonzero_ast_quasis_children_comments_and_decode_map() {
    let arena = Allocator::default();
    let selected = "&#96;日本&#36;{ /*c*/a+b }z&#96;";
    let source = format!("é {selected} tail");
    let span = Span::new(3, (3 + selected.len()) as u32);
    let original = retained(&arena, &source, span, Lang::Ts, true);
    let Expression::TemplateLiteral(template) = original.expression().unwrap() else {
        panic!("original TemplateLiteral")
    };
    let quasis = template.quasis.as_ptr();
    let children = template.expressions.as_ptr();
    let map = original.source().decode_map().unwrap().segments().as_ptr();
    let comments = original
        .comments()
        .map(|comment| {
            (
                comment.authored_span().unwrap(),
                comment.text().unwrap().as_ptr(),
            )
        })
        .collect::<std::vec::Vec<_>>();
    let root = SourceRoot::new(&source).unwrap();
    let block = root.block(selected, 3);
    // Equal bytes in a foreign allocation do not establish source custody.
    assert!(block.is_err());
    let block = root.block(&source[3..span.end as usize], 3).unwrap();
    let document = expression_document(&original, block, &arena).unwrap();
    assert_eq!(
        print(
            document.document(),
            &PrintOptions {
                width: 200,
                ..Default::default()
            }
        ),
        "&#96;日本&#36;{ /*c*/a + b}z&#96;"
    );
    assert!(core::ptr::eq(document.original(), &original));
    assert_eq!(template.quasis.as_ptr(), quasis);
    assert_eq!(template.expressions.as_ptr(), children);
    assert_eq!(
        original.source().decode_map().unwrap().segments().as_ptr(),
        map
    );
    assert_eq!(
        original
            .comments()
            .map(|comment| (
                comment.authored_span().unwrap(),
                comment.text().unwrap().as_ptr()
            ))
            .collect::<std::vec::Vec<_>>(),
        comments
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
fn tagged_templates_and_unsupported_substitutions_refuse_the_complete_original_tree() {
    for source in [
        "tag`a${b}c`",
        "tag`\\unicode`",
        "`a${fn(...b)}c`",
        "`a${b as T}c`",
        "`a${b=1}c`",
        "`a${++b}c`",
        "`a${obj?.b}c`",
    ] {
        let arena = Allocator::default();
        let original = retained(
            &arena,
            source,
            Span::new(0, source.len() as u32),
            Lang::Ts,
            false,
        );
        super::refusals::assert_unsupported(&original, source, &arena);
    }
}

#[test]
fn nested_template_substitutions_obey_the_existing_document_depth_limit() {
    let source = format!("`${{{}a}}`", "!".repeat(15));
    assert_preserved(&source, false);
    let source = format!("`${{{}a}}`", "!".repeat(16));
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
}

#[test]
fn nested_template_token_admission_remains_independent_of_document_depth() {
    let mut source = "a".to_owned();
    for _ in 0..16 {
        source = format!("`${{{source}}}`");
    }
    let arena = Allocator::default();
    let original = retained(
        &arena,
        &source,
        Span::new(0, source.len() as u32),
        Lang::Js,
        false,
    );
    let hole = vize_ir_l1::embed::syntax::EmbedHole::TokenBudget;
    assert_eq!(original.hole(), Some(hole));
    assert!(original.expression().is_none());
    assert_eq!(
        expression_document(
            &original,
            SourceRoot::new(&source).unwrap().whole_block(),
            &arena
        )
        .unwrap_err(),
        ExpressionRefusal::Unadmitted { hole: Some(hole) }
    );
}

#[test]
fn formerly_refused_plain_template_sequence_children_now_preserve_the_complete_original() {
    let source = "/*kept*/ a,`x`";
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
        "/*kept*/ a, `x`"
    );
    assert_preserved(source, false);
}
