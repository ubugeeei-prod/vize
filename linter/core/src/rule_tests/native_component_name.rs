//! The filename rule reports through the context of the template it owns.

use crate::Linter;
use crate::rules::vue::ComponentFileNameCasing;
use vize_ir_l1::markup::ComponentTagAnalysis;
use vize_linter_rule::native::template::{
    NativeTemplateLintContext, NativeTemplateLintRefusal, NativeTemplateRule,
};
use vize_shared_lib::{Allocator, SourceRoot};

#[test]
fn art_filename_skips_only_the_genuine_owned_root_callback() {
    let allocator = Allocator::new();
    let block = SourceRoot::new("<div />").unwrap().whole_block();
    let root = ComponentTagAnalysis::parse_in(&allocator, block).unwrap();
    let foreign = ComponentTagAnalysis::parse_in(&allocator, block).unwrap();
    let linter = Linter::new();
    let rule = ComponentFileNameCasing;
    for filename in [
        "Badge.art.vue",
        r"C:\元\Badge.art.vue",
        "/元/Bad_File.art.vue",
    ] {
        let mut context =
            NativeTemplateLintContext::for_test(linter.native_lint_policy(), &root, filename);
        assert_eq!(
            NativeTemplateRule::run_on_template(&rule, &mut context, &foreign),
            Err(NativeTemplateLintRefusal::SourceMismatch)
        );
        NativeTemplateRule::run_on_template(&rule, &mut context, &root).unwrap();
        let result = context.into_result();
        assert_eq!(result.filename.as_str(), filename);
        assert!(result.diagnostics.is_empty());
        assert_eq!((result.error_count, result.warning_count), (0, 0));
    }
}
