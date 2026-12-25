//! Prop-check echoes against earlier directives, in and out of generated order.

use vize_shared_lib::String as CompactString;

use super::{DIRECTIVE_POLICY_IGNORE, with_component_prop_echoes};
use crate::batch::virtual_project::content_mapper::protocol::{
    ContentMapperDiagnosticDirective, ContentMapperDiagnosticDirectives,
};
use crate::virtual_ts::VizeMapping;

const CHECK: &str = "const __vize_prop_check_0: T = v;";
const LITERAL: &str = "\"count\": v";

/// `a` and `c` have a literal owner, `b` does not.
fn generated() -> (CompactString, Vec<VizeMapping>) {
    let mut text = CompactString::default();
    let mut row = |entry: &str, source: std::ops::Range<usize>| {
        let start = text.len();
        text.push_str(entry);
        text.push('\n');
        VizeMapping::new(start..start + entry.len(), source)
    };
    let rows = vec![
        row(CHECK, 10..15),
        row(CHECK, 20..25),
        row(CHECK, 30..35),
        row(LITERAL, 30..35),
        row(LITERAL, 10..15),
    ];
    (text, rows)
}

fn echo(mapping: &VizeMapping) -> ContentMapperDiagnosticDirective {
    ContentMapperDiagnosticDirective([
        mapping.src_range.start,
        mapping.src_range.len(),
        mapping.gen_range.start,
        mapping.gen_range.end,
        DIRECTIVE_POLICY_IGNORE,
        0,
    ])
}

fn rows_after(
    existing: &[ContentMapperDiagnosticDirective],
    text: &str,
    mappings: &[VizeMapping],
) -> Vec<ContentMapperDiagnosticDirective> {
    let existing = ContentMapperDiagnosticDirectives {
        unused_expect_directive_diagnostics: Vec::new(),
        directives: existing.to_vec(),
    };
    with_component_prop_echoes(Some(existing), text, mappings, &[])
        .unwrap()
        .directives
}

#[test]
fn checks_with_a_literal_owner_echo_in_generated_order() {
    let (text, mappings) = generated();
    let expected = [echo(&mappings[0]), echo(&mappings[2])];
    assert_eq!(rows_after(&[], &text, &mappings), expected);
    // The same rows emitted out of order still all compare with each other.
    let mut reversed = mappings;
    reversed.reverse();
    assert_eq!(rows_after(&[], &text, &reversed), expected);
}

#[test]
fn an_echo_yields_to_an_overlapping_directive_and_keeps_a_touching_one() {
    let (text, mappings) = generated();
    let [first, last] = [echo(&mappings[0]), echo(&mappings[2])];
    let directive = |start, end| {
        ContentMapperDiagnosticDirective([0, 4, start, end, DIRECTIVE_POLICY_IGNORE, 0])
    };
    let ContentMapperDiagnosticDirective([_, _, start, end, ..]) = last;
    let inside = directive(start + 1, start + 2);
    assert_eq!(rows_after(&[inside], &text, &mappings), [first, inside]);
    let touching = directive(end, end + 1);
    assert_eq!(
        rows_after(&[touching], &text, &mappings),
        [first, last, touching]
    );
    let empty = directive(start, start);
    assert_eq!(rows_after(&[empty], &text, &mappings).len(), 3);
    // Two checks over one range: the second overlaps the admitted first.
    let twice = [
        mappings[0].clone(),
        mappings[0].clone(),
        mappings[4].clone(),
    ];
    assert_eq!(rows_after(&[], &text, &twice), [first]);
}
