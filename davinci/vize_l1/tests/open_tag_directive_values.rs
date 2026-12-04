//! Literal original directive-value geometry, without an allocated surface tree.

use vize_l1::container::Vue;

fn mask(header: &str, include_end: bool) -> std::vec::Vec<usize> {
    (0..=header.len() + 1)
        .filter(|offset| {
            Vue.any_open_tag_directive_value(header, "match", |span| {
                *offset >= span.start as usize
                    && (*offset < span.end as usize || include_end && *offset == span.end as usize)
            })
        })
        .collect()
}

#[test]
fn original_nonempty_and_explicit_empty_ranges_keep_their_endpoint_policy() {
    assert_eq!(
        mask("<template v-match=\"result\">", false),
        [19, 20, 21, 22, 23, 24]
    );
    assert_eq!(
        mask("<template v-match=\"result\">", true),
        [19, 20, 21, 22, 23, 24, 25]
    );
    assert!(mask("<template v-match=\"\">", false).is_empty());
    assert_eq!(mask("<template v-match=\"\">", true), [19]);
    assert!(mask("<template v-match>", true).is_empty());
}

#[test]
fn every_duplicate_value_remains_visible() {
    assert_eq!(
        mask("<template v-match=\"first\" v-match=\"second\">", false),
        [19, 20, 21, 22, 23, 35, 36, 37, 38, 39, 40]
    );
}

#[test]
fn first_predicate_match_short_circuits_while_later_freezing_still_refuses() {
    for (header, expected) in [
        ("<template v-match=\"first\" v-match=\"second\">", true),
        (
            "<template v-match=\"first\" v-match=\"second\" v-pre>",
            false,
        ),
    ] {
        let mut calls = 0;
        let matched = Vue.any_open_tag_directive_value(header, "match", |_| {
            calls += 1;
            true
        });
        assert_eq!(matched, expected, "{header}");
        assert_eq!(calls, 1, "{header}");
    }
    let mut calls = 0;
    assert!(!Vue.any_open_tag_directive_value(
        "<template v-match=\"first\" v-match=\"second\">",
        "match",
        |_| {
            calls += 1;
            false
        }
    ));
    assert_eq!(calls, 2);
}

#[test]
fn completed_argument_or_nonempty_modifier_refuses_only_its_own_value() {
    for header in [
        "<template v-match:x=\"result\">",
        "<template v-match:[x]=\"result\">",
        "<template v-match.once=\"result\">",
    ] {
        assert!(mask(header, true).is_empty(), "{header}");
    }
    assert_eq!(
        mask("<template v-match.=\"result\">", false),
        [20, 21, 22, 23, 24, 25]
    );
    // The original lexer emits no argument event for an empty `:` recovery.
    assert_eq!(
        mask("<template v-match:=\"result\">", false),
        [20, 21, 22, 23, 24, 25]
    );
}

#[test]
fn frozen_headers_refuse_values_on_both_sides_of_any_semantic_pre() {
    for header in [
        "<template v-pre v-match=\"result\">",
        "<template v-match=\"result\" v-pre>",
        "<template v-match=\"result\" v-pre:x>",
        "<template v-pre.once v-match=\"result\">",
    ] {
        assert!(mask(header, true).is_empty(), "{header}");
    }
}

#[test]
fn entities_and_unicode_retain_authored_byte_extents() {
    for value in [
        "雪😀café",
        "&amp;",
        "&NotEqualTilde;",
        "&#x1f600;",
        "  x\r\n",
    ] {
        let header = vize_l0::cstr!("<template v-match=\"{value}\">");
        assert_eq!(
            mask(&header, false),
            (19..19 + value.len()).collect::<std::vec::Vec<_>>()
        );
    }
}

#[test]
fn incomplete_or_nonopening_frames_never_authorize_a_match() {
    for header in [
        "<template v-match=\"result\"",
        "<template v-match=\"result>",
        "text<template v-match=\"result\">",
        "</template v-match=\"result\">",
    ] {
        assert!(mask(header, true).is_empty(), "{header}");
    }
}
