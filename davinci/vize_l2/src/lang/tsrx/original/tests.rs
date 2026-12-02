use crate::{lang::tsrx::lower, op::Op};
use vize_l0::{Allocator, Span, String};
use vize_l1::markup::tsrx::parse;

#[test]
fn issuer_borrows_each_actual_region_in_source_order_without_resealing() {
    let arena = Allocator::default();
    let source = "const A = <div>one</div>; const B = <span>two</span>;";
    let module = parse(&arena, source);
    let owner = lower(&arena, &module).unwrap();
    let regions = owner.original_regions().collect::<alloc::vec::Vec<_>>();
    assert_eq!(regions.len(), 2);
    for (index, region) in regions.iter().enumerate() {
        assert!(core::ptr::eq(
            region.artifact(),
            owner.regions()[index].artifact()
        ));
        assert!(core::ptr::eq(region.source(), source));
        assert!(core::ptr::eq(region.artifact().source(), source));
    }
    let first = source.find("<div>").unwrap() as u32;
    let second = source.find("<span>").unwrap() as u32;
    assert_eq!(regions[0].span(), Span::new(first, first + 14));
    assert_eq!(regions[1].span(), Span::new(second, second + 16));
    let [Op::Element(element)] = regions[0].artifact().root().ops.as_slice() else {
        panic!("actual first original root");
    };
    assert_eq!(element.tag, "div");
}

#[test]
fn equal_foreign_source_has_its_own_region_owner_and_never_replaces_the_borrow() {
    let arena = Allocator::default();
    let source = "const A = <span>same</span>;";
    let foreign_source = String::from(source);
    let module = parse(&arena, source);
    let foreign_module = parse(&arena, &foreign_source);
    let owner = lower(&arena, &module).unwrap();
    let foreign_owner = lower(&arena, &foreign_module).unwrap();
    let original = owner.original_regions().next().unwrap();
    let foreign = foreign_owner.original_regions().next().unwrap();
    assert_eq!(original.span(), foreign.span());
    assert_eq!(original.source(), foreign.source());
    assert!(!core::ptr::eq(original.source(), foreign.source()));
    assert!(!core::ptr::eq(original.artifact(), foreign.artifact()));
    assert!(core::ptr::eq(
        original.artifact(),
        owner.regions()[0].artifact()
    ));
}

#[test]
fn zero_region_completion_issues_no_original_region() {
    let arena = Allocator::default();
    let module = parse(&arena, "type Only = string;\n");
    let owner = lower(&arena, &module).unwrap();
    assert_eq!(owner.original_regions().len(), 0);
}
