use vize_l0::Span;

use super::{EmitDocument, NoLinks, Recorded, Writer};
use crate::runtime::Helper;

#[test]
#[cfg(test)]
#[cfg(target_pointer_width = "64")]
fn plain_text_retains_compact_growth_and_heap_ownership() {
    use super::PlainText;
    use vize_l0::String;

    for capacity in [0, 1, 23, 24, 25, 31, 32, 64, 257] {
        let mut expected = String::with_capacity(capacity);
        let mut actual = PlainText::with_capacity(capacity);
        for text in [
            "",
            "é",
            "雪",
            "export default ",
            "🌸",
            "x".repeat(91).as_str(),
        ] {
            expected.push_str(text);
            actual.push_str(text);
            assert_eq!(&*actual, expected.as_str());
            let allocated = match &actual {
                PlainText::Compact(text) => text.capacity(),
                PlainText::Heap(text) => text.capacity(),
            };
            assert_eq!(allocated, expected.capacity());
        }
        for literal in [
            "",
            "x",
            "雪\n\"\\\0",
            "long_prop_name_which_exceeds_inline_storage",
        ] {
            vize_l0::js_string::push_js_string_literal(&mut expected, literal);
            actual.quoted(literal);
            assert_eq!(&*actual, expected.as_str());
        }
        let pointer = actual.as_ptr();
        let finished = actual.into_compact();
        assert_eq!(finished, expected);
        assert_eq!(finished.capacity(), expected.capacity());
        assert_eq!(finished.as_ptr(), pointer);
    }
}

#[test]
fn writes_indented_lines() {
    let mut writer = Writer::<NoLinks>::default();
    writer.push("{");
    writer.indent();
    writer.newline();
    writer.push("a");
    writer.deindent();
    writer.deindent();
    writer.newline();
    writer.push("}");
    assert_eq!(writer.as_str(), "{\n  a\n}");
}

#[test]
fn deep_indentation_spans_chunks() {
    let mut writer = Writer::<NoLinks>::default();
    for _ in 0..20 {
        writer.indent();
    }
    writer.newline();
    assert_eq!(writer.len(), 41);
}

#[test]
fn unrecorded_links_leave_text_identical() {
    let mut writer = Writer::<NoLinks>::default();
    writer.anchor(3);
    writer.push_linked("_ctx.a", Span::new(3, 4));
    writer.push_named("b", Span::new(5, 6), "b");
    assert_eq!(writer.as_str(), "_ctx.ab");
}

#[test]
fn preamble_is_joined_last_and_helpers_merge() {
    let (Some(first), Some(second)) = (Helper::from_index(1), Helper::from_index(0)) else {
        return;
    };
    let mut body = Writer::<NoLinks>::default();
    body.use_helper(first);
    body.push("body");
    let mut preamble = Writer::<NoLinks>::default();
    preamble.use_helper(second);
    preamble.use_helper(first);
    preamble.push("head;");
    let done = body.finish_with_preamble(preamble);
    assert_eq!(done.text.as_str(), "head;body");
    assert_eq!(done.helpers.in_use_order(), &[first, second]);
}

#[test]
fn append_merges_fragment_helpers_once() {
    let Some(helper) = Helper::from_index(127) else {
        return;
    };
    assert!(Helper::from_index(128).is_none());
    let mut outer = Writer::<NoLinks>::default();
    outer.use_helper(helper);
    let mut inner = Writer::<NoLinks>::default();
    inner.use_helper(helper);
    inner.push("x");
    outer.append(inner);
    assert_eq!(outer.as_str(), "x");
    assert_eq!(outer.helpers().in_use_order(), &[helper]);
}

#[test]
fn recorded_writer_matches_emit_document() {
    let mut expected = EmitDocument::new(true);
    expected.push_str("head;");
    expected.anchor(2);
    expected.push_linked("_ctx.a", Span::new(2, 3));
    expected.push_named("b", Span::new(4, 5), "b");

    let mut preamble = Writer::<Recorded>::default();
    preamble.push("head;");
    let mut body = Writer::<Recorded>::default();
    body.anchor(2);
    body.push_linked("_ctx.a", Span::new(2, 3));
    let mut fragment = Writer::<Recorded>::default();
    fragment.push_named("b", Span::new(4, 5), "b");
    body.append(fragment);

    let document = body.finish_with_preamble(preamble).into_document();
    assert_eq!(document, expected);
    assert_eq!(
        document.source_map("a.vue", "0123456"),
        expected.source_map("a.vue", "0123456")
    );
}

#[test]
fn unrecorded_writer_finishes_without_links() {
    let mut writer = Writer::<NoLinks>::default();
    writer.push_linked("x", Span::new(0, 1));
    let document = writer.finish().into_document();
    assert!(!document.is_recording());
    assert!(document.links().is_empty());
    assert_eq!(document.as_str(), "x");
}

#[test]
fn linked_fragments_open_with_their_enclosing_unit() {
    let mut inner = Writer::<Recorded>::default();
    inner.push("f(");
    inner.push_linked("a", Span::new(9, 10));
    inner.push(")");
    let mut writer = Writer::<Recorded>::default();
    writer.push_linked("x = ", Span::new(0, 4));
    writer.append_linked(inner, Span::new(4, 12));
    let document = writer.finish().into_document();
    assert_eq!(document.as_str(), "x = f(a)");
    let units: Vec<_> = document
        .links()
        .iter()
        .map(|link| (link.generated, link.authored))
        .collect();
    assert_eq!(
        units,
        [
            (Span::new(0, 4), Span::new(0, 4)),
            (Span::new(4, 8), Span::new(4, 12)),
            (Span::new(6, 7), Span::new(9, 10)),
        ]
    );
    let mut plain = Writer::<NoLinks>::default();
    plain.push("x = ");
    let mut fragment = Writer::<NoLinks>::default();
    fragment.push("f(a)");
    plain.append_linked(fragment, Span::new(4, 12));
    assert_eq!(plain.as_str(), document.as_str());
}
