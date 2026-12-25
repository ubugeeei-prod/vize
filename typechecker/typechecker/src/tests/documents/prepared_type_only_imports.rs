//! The pinned SFC of the prepared import facts yields both whole documents.

use oxc_allocator::Allocator;
use oxc_parser::Parser;
use oxc_span::SourceType;

use crate::batch::{ImportRewriter, ImportSourceMap, generate_vue_document_virtual_ts};
use crate::virtual_ts::VirtualTsOptions;

const FIXTURE: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/typechecker/prepared-type-only-import-facts/Imports.vue.txt"
));

#[test]
fn pinned_sfc_generates_default_and_hoisted_documents() {
    for hoist in [false, true] {
        let document = generate_vue_document_virtual_ts(
            std::path::Path::new("src/Imports.vue"),
            FIXTURE,
            &VirtualTsOptions::default(),
            &ImportRewriter::new(),
            hoist,
        )
        .unwrap();
        assert_eq!(document.code, document.pre_rewrite_code);
        assert_eq!(document.import_source_map, ImportSourceMap::default());
        assert_eq!(document.source_type, SourceType::ts());
        assert_eq!(document.virtual_suffix, ".ts");
        let allocator = Allocator::default();
        let parsed = Parser::new(&allocator, &document.code, SourceType::ts()).parse();
        assert_eq!(
            parsed.diagnostics.len(),
            0,
            "{hoist}: {:?}",
            parsed.diagnostics
        );
    }
}
