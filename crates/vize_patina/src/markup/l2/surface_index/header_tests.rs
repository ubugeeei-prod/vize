//! No partial receipt, and both target widths retain the previous footprints.

use super::{IndexedElement, Level, build, build_with_lint_headers};
use vize_l0::Allocator;
use vize_l1::markup::{Element, SurfaceChild};

#[test]
fn a_nonpartition_never_publishes_a_completed_prefix() {
    let arena = Allocator::new();
    let (mut tree, errors) = vize_l1::markup::parse(&arena, "<div/><template key='a'/><span/>");
    assert!(errors.is_empty());
    assert!(build_with_lint_headers(&arena, &tree).is_some());
    // Keep a valid prefix, then make two source siblings descend in offset.
    tree.children.swap(1, 2);
    assert!(build(&arena, &tree).is_none());
    assert!(build_with_lint_headers(&arena, &tree).is_none());
}

#[allow(dead_code)]
struct OriginalIndexedElement<'a> {
    start: u32,
    element: &'a Element<'a>,
    siblings: &'a [SurfaceChild<'a>],
    in_pre: bool,
    frozen: bool,
}

#[allow(dead_code)]
struct OriginalLevel<'a> {
    children: &'a [SurfaceChild<'a>],
    next: usize,
    after: Option<u32>,
    before: Option<u32>,
    in_pre: bool,
    frozen: bool,
}

#[test]
fn header_state_fits_original_index_and_level_layout_on_this_target() {
    use std::mem::{align_of, size_of};
    assert_eq!(
        size_of::<IndexedElement<'_>>(),
        size_of::<OriginalIndexedElement<'_>>()
    );
    assert_eq!(
        align_of::<IndexedElement<'_>>(),
        align_of::<OriginalIndexedElement<'_>>()
    );
    assert_eq!(size_of::<Level<'_>>(), size_of::<OriginalLevel<'_>>());
    assert_eq!(align_of::<Level<'_>>(), align_of::<OriginalLevel<'_>>());
    #[cfg(target_pointer_width = "64")]
    assert_eq!(size_of::<IndexedElement<'_>>(), 32);
    #[cfg(target_pointer_width = "32")]
    assert_eq!(size_of::<IndexedElement<'_>>(), 20);
}
