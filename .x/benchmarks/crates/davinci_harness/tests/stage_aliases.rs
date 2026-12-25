//! Davinci stage aliases resolve as real crate names for implementation code.

use vize_ir_l2::dump::Page as L2Page;
use vize_ir_l2::verify::Rigor;
use vize_shared_lib::Allocator;

#[test]
fn l0_l1_l2_and_l1_to_l2_aliases_compile_as_crate_names() {
    let allocator = Allocator::new();
    let (tree, errors) = vize_ir_l1::markup::parse(&allocator, "<div>{{ msg }}</div>");
    let lowered = vize_ir_l1_to_l2::lower(&allocator, &tree, &errors);
    let folio = L2Page::of(&lowered.artifact.root.ops);
    let diagnostics = vize_ir_l2::verify::verify(&folio, Rigor::Raw);

    assert!(errors.is_empty());
    assert!(diagnostics.is_empty());
}
