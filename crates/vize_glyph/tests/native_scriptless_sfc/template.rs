//! Complete original SFC outcomes, not an extracted-string success claim.

use super::{assert_fixed, assert_original, options};
use oxc_ast::ast::Expression;
use vize_glyph::native_doc::{
    ExpressionRefusal, LineEnding, NativeSfcRefusal, NativeTemplateRefusal,
    ObservedNativeTemplateRefusal, observe_native_sfc_in,
};
use vize_l0::{Allocator, Span};

#[test]
fn whole_scriptless_sfc_retains_prologue_tags_raw_quasis_comments_and_tail() {
    for (content, expected) in [
        ("`$&#123; a }$&#123; b }`", "`$&#123;a}$&#123;b}`"),
        ("`a$&#123;b+c}d`", "`a$&#123;b + c}d`"),
        (
            "&#96;a&#36;{&#96;b&#36;{c+d}e&#96;}f&#96;",
            "&#96;a&#36;{&#96;b&#36;{c + d}e&#96;}f&#96;",
        ),
        (
            "&#96;a&#36;&#123;b&#43;c&#125;d&#96;",
            "&#96;a&#36;&#123;b &#43; c&#125;d&#96;",
        ),
        ("`a\r\n$&#123;b/*keep*/}z`", "`a\r\n$&#123;b/*keep*/}z`"),
    ] {
        let source = format!(
            "\u{feff}<!--前-->\r\n<template lang='html'><!--inside--><p>{{{{{content}}}}}</p></template><!--尾-->\r\n"
        );
        for ending in [LineEnding::Lf, LineEnding::CrLf] {
            let policy = options(200, 2, ending);
            let arena = Allocator::default();
            let owner = observe_native_sfc_in(&arena, &source, policy);
            assert_original(&owner, &source, policy);
            assert_eq!(owner.operands().len(), 1);
            // A physical raw newline forces the interpolation frame to break,
            // while the literal's own CRLF bytes stay verbatim.
            let body = if !content.contains('\n') {
                format!("<p>{{{{ {expected} }}}}</p>")
            } else {
                let newline = super::newline(ending);
                format!("<p>{{{{{newline}    {expected}{newline}  }}}}</p>")
            };
            assert_eq!(
                owner.format().unwrap().code,
                format!(
                    "\u{feff}<!--前-->\r\n<template lang='html'><!--inside-->{body}</template><!--尾-->\r\n"
                )
            );
            assert_fixed(&source, policy);
        }
        for width in [0, 1, 7, 80] {
            assert_fixed(&source, options(width, 2, LineEnding::CrLf));
        }
    }
}

#[test]
fn unsupported_late_substitution_retains_prior_operands_and_the_original_whole_source() {
    let source =
        "<!--前--><template>{{1n}}<p>{{`a$&#123;fn(...x)}z`}}</p>{{later}}</template><!--尾-->";
    let arena = Allocator::default();
    let owner = observe_native_sfc_in(&arena, source, Default::default());
    assert!(core::ptr::eq(owner.source(), source));
    assert!(owner.l1ir().admitted().is_ok());
    let refusal = NativeSfcRefusal::Template(ObservedNativeTemplateRefusal::Document {
        index: 1,
        refusal: NativeTemplateRefusal::Expression {
            offset: 9,
            refusal: ExpressionRefusal::UnsupportedNode {
                span: Span::new(4, 12),
            },
        },
    });
    assert_eq!(owner.refusal(), Some(refusal));
    assert_eq!(owner.format().unwrap_err(), refusal);
    assert_eq!(owner.document().unwrap_err(), refusal);
    assert_eq!(owner.operands().len(), 2);
    assert_eq!(owner.operands().first().unwrap().raw_content(), "1n");
    let current = owner.operands().get(1).unwrap();
    assert_eq!(current.raw_content(), "`a$&#123;fn(...x)}z`");
    let Expression::TemplateLiteral(template) = current.syntax().expression().unwrap() else {
        panic!("original refused TemplateLiteral")
    };
    let Expression::CallExpression(call) = template.expressions.first().unwrap() else {
        panic!("original unsupported Call")
    };
    assert_eq!(
        current.syntax().decoded_span(call.span).unwrap(),
        Span::new(4, 12)
    );
    assert!(owner.interpolation_failure().is_none());
    assert!(owner.selected().is_some());
}

#[test]
fn raw_substitution_boundaries_still_refuse_at_the_original_descriptor() {
    for content in ["`a${b+c}d`", "`a${`b${c+d}e`}f`", "`a${fn(...x)}z`"] {
        let source = format!("<!--前--><template><p>{{{{{content}}}}}</p></template><!--尾-->");
        let arena = Allocator::default();
        let owner = observe_native_sfc_in(&arena, &source, Default::default());
        assert!(core::ptr::eq(owner.source(), source.as_str()));
        assert!(owner.l1ir().admitted().is_err());
        assert!(
            owner.l1ir().issues().iter().any(|issue| issue.code
                == vize_l1::container::vue::DescriptorIssueCode::UnsupportedBoundary)
        );
        assert_eq!(owner.refusal(), Some(NativeSfcRefusal::Descriptor));
        assert_eq!(owner.document().unwrap_err(), NativeSfcRefusal::Descriptor);
        assert_eq!(owner.format().unwrap_err(), NativeSfcRefusal::Descriptor);
        assert!(owner.operands().is_empty());
        assert!(owner.selected().is_none());
    }
}
