//! Root-span frames retain exact borrowed bytes and the existing read errors.
use crate::{SourceBlock, SourceFrameError, SourceRoot, Span, String};

#[test]
fn root_span_selects_the_actual_unicode_slice_and_empty_positions() {
    let source = String::from("aéaé");
    let root = source.as_str();
    for span in [
        Span::new(1, 3),
        Span::new(4, 6),
        Span::new(3, 3),
        Span::new(6, 6),
    ] {
        let actual = SourceBlock::from_root_span(root, span).expect("actual root span");
        let expected = root
            .get(span.start as usize..span.end as usize)
            .expect("direct root slice");
        assert_eq!(actual.span(), span);
        assert_eq!(actual.source(), expected);
        assert_eq!(actual.source().as_ptr(), expected.as_ptr());
        assert_eq!(actual.root_source().as_ptr(), root.as_ptr());
    }
    let empty = String::from("");
    let actual = SourceBlock::from_root_span(empty.as_str(), Span::new(0, 0))
        .expect("empty root's actual position");
    assert_eq!(actual.span(), Span::new(0, 0));
    assert_eq!(actual.source().as_ptr(), empty.as_str().as_ptr());
}

#[test]
fn root_span_does_not_replace_the_root_with_foreign_equal_bytes() {
    let source = String::from("aéaé");
    let foreign = String::from("aéaé");
    let selected = Span::new(4, 6);
    let actual = SourceBlock::from_root_span(source.as_str(), selected).expect("actual root");
    let other = SourceBlock::from_root_span(foreign.as_str(), selected).expect("foreign root");
    assert_eq!(actual.source(), other.source());
    assert_eq!(actual.root_source().as_ptr(), source.as_str().as_ptr());
    assert_eq!(other.root_source().as_ptr(), foreign.as_str().as_ptr());
    let root = SourceRoot::new(source.as_str()).expect("actual root");
    assert_eq!(
        root.block(other.source(), selected.start),
        Err(SourceFrameError::BlockNotRootSlice)
    );
    let first = SourceBlock::from_root_span(source.as_str(), Span::new(1, 3))
        .expect("equal text at another actual position");
    assert_eq!(actual.source(), first.source());
    assert_eq!(
        root.block(first.source(), selected.start),
        Err(SourceFrameError::BlockNotRootSlice)
    );
}

#[test]
fn root_span_preserves_the_previous_read_errors_for_every_small_range() {
    for source in ["", "a", "aé🧭z"] {
        for start in [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, u32::MAX] {
            for end in [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, u32::MAX] {
                let previous = source
                    .get(start as usize..end as usize)
                    .ok_or(SourceFrameError::BlockBoundary)
                    .and_then(|slice| SourceRoot::new(source)?.block(slice, start));
                assert_eq!(
                    SourceBlock::from_root_span(source, Span::new(start, end)),
                    previous,
                    "{source:?} at {start}..{end}"
                );
            }
        }
    }
}
