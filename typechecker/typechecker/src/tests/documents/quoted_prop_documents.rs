//! Quoted, Unicode and dollar prop names keep the generated document parseable.

use oxc_allocator::Allocator;
use oxc_parser::Parser;
use oxc_span::SourceType;

use crate::batch::{ImportRewriter, generate_vue_document_virtual_ts};
use crate::virtual_ts::VirtualTsOptions;

const SOURCE: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/typechecker/quoted-prop-setup-anchors/quoted-properties-and-unicode.vue.txt"
));

#[test]
fn quoted_prop_keys_generate_a_parseable_document() {
    let output = generate_vue_document_virtual_ts(
        std::path::Path::new("Identifiers.vue"),
        SOURCE,
        &VirtualTsOptions::default(),
        &ImportRewriter::new(),
        false,
    )
    .unwrap();
    let allocator = Allocator::default();
    let parsed = Parser::new(&allocator, &output.pre_rewrite_code, SourceType::ts()).parse();
    assert_eq!(parsed.diagnostics.len(), 0);
}
