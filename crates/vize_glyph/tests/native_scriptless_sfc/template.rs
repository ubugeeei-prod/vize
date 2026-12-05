//! Complete original SFC outcomes, not an extracted-string success claim.

use super::{assert_fixed, assert_original, options};
use vize_glyph::native_doc::{LineEnding, observe_native_sfc_in};
use vize_l0::Allocator;

#[test]
fn whole_scriptless_sfc_retains_prologue_tags_raw_quasis_comments_and_tail() {
    for (content, expected) in [
        ("`${ a }${ b }`", "`${a}${b}`"),
        ("`a${b+c}d`", "`a${b + c}d`"),
        ("`a${`b${c+d}e`}f`", "`a${`b${c + d}e`}f`"),
        (
            "&#96;a&#36;&#123;b&#43;c&#125;d&#96;",
            "&#96;a&#36;&#123;b &#43; c&#125;d&#96;",
        ),
        ("`a\r\n${b/*keep*/}z`", "`a\r\n${b/*keep*/}z`"),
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
    let source = "<!--前--><template>{{1n}}<p>{{`a${fn(...x)}z`}}</p>{{later}}</template><!--尾-->";
    let arena = Allocator::default();
    let owner = observe_native_sfc_in(&arena, source, Default::default());
    assert!(core::ptr::eq(owner.source(), source));
    assert!(owner.l1ir().admitted().is_ok());
    assert!(owner.refusal().is_some());
    assert!(owner.format().is_err());
    assert!(owner.document().is_err());
    assert!(
        owner
            .operands()
            .iter()
            .any(|operand| operand.raw_content() == "1n")
    );
    assert!(
        owner
            .operands()
            .iter()
            .all(|operand| operand.raw_content() != "later")
    );
    assert!(owner.interpolation_failure().is_none());
    assert!(owner.selected().is_some());
}
