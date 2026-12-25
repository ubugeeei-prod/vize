//! Whole SFCs retain literal spelling, outer source and exact refusal ownership.

use super::{assert_fixed, assert_original, newline, options};
use vize_formatter::native_doc::{LineEnding, observe_native_sfc_in};
use vize_shared_lib::Allocator;

#[test]
fn whole_regexp_sfc_preserves_original_prologue_headers_escaped_pattern_flags_and_tail() {
    for literal in ["/x/", r"/a\/b/ig", "&#47;x&#47;ig", r"/\}\}/"] {
        let source = format!(
            "\u{feff}<!--前-->\r\n<template lang='html'><!--keep--><p>{{{{{literal}}}}}</p></template><!--尾-->\r\n"
        );
        for width in [0, 1, 7, 200] {
            for ending in [LineEnding::Lf, LineEnding::CrLf] {
                let arena = Allocator::default();
                let policy = options(width, 2, ending);
                let owner = observe_native_sfc_in(&arena, &source, policy);
                assert_original(&owner, &source, policy);
                let body = if width < 200 {
                    let nl = newline(ending);
                    format!("<p>{{{{{nl}    {literal}{nl}  }}}}</p>")
                } else {
                    format!("<p>{{{{ {literal} }}}}</p>")
                };
                let result = owner.format().unwrap();
                assert_eq!(
                    result.code,
                    format!(
                        "\u{feff}<!--前-->\r\n<template lang='html'><!--keep-->{body}</template><!--尾-->\r\n"
                    )
                );
                assert!(result.changed);
                assert_fixed(&source, policy);
            }
        }
    }
}
