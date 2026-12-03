//! Ordered unique occurrence contracts shared by the owning and borrowed paths.

use super::{collect_specifier_occurrences, collect_specifier_spans};
use crate::PackageResolutionMode::{Contextual, Import, Require};
use oxc_span::SourceType;
use vize_carton::{String, cstr};

#[test]
fn repeated_syntax_forms_keep_one_occurrence_per_spelling_and_mode() {
    let source = r#"
import A from 'same';
export { A as Exported } from 'same';
import('same');
require('same');
import type { X } from 'same' with { 'resolution-mode': 'require' };
export * from 'same';
import('same');
import type { Y } from 'same' with { 'resolution-mode': 'import' };
"#;
    let expected = vec![
        (String::from("same"), Contextual),
        (String::from("same"), Import),
        (String::from("same"), Require),
    ];
    // Eight raw occurrences uses the consuming path; the ninth duplicate
    // enters the unchanged borrowed/hash path. Neither can merge modes.
    for (source, raw_count) in [
        (cstr!("{source}"), 8),
        (cstr!("{source}require('same');"), 9),
    ] {
        assert_eq!(
            collect_specifier_spans(&source, SourceType::ts()).len(),
            raw_count
        );
        assert_eq!(
            collect_specifier_occurrences(&source, SourceType::ts()),
            expected
        );
    }
}

#[test]
fn occurrence_order_is_first_seen_tuple_order_not_sorted_spelling() {
    let source = "import 'zebra'; import('alpha'); require('zebra'); export * from 'zebra'; import('alpha'); require('beta'); import 'zebra';";
    assert_eq!(
        collect_specifier_occurrences(source, SourceType::ts()),
        vec![
            (String::from("zebra"), Contextual),
            (String::from("alpha"), Import),
            (String::from("zebra"), Require),
            (String::from("beta"), Require),
        ]
    );
}

#[test]
fn owned_occurrence_names_outlive_the_source_and_parser_spans() {
    let occurrences = {
        let source = cstr!(
            "import A from '@example/a-module-name-that-exceeds-inline-string-capacity'; require('@example/a-module-name-that-exceeds-inline-string-capacity');"
        );
        collect_specifier_occurrences(&source, SourceType::ts())
    };
    assert_eq!(occurrences.len(), 2);
    assert_eq!(
        occurrences[0].0,
        "@example/a-module-name-that-exceeds-inline-string-capacity"
    );
    assert_eq!(occurrences[1].0, occurrences[0].0);
    assert_eq!((occurrences[0].1, occurrences[1].1), (Contextual, Require));
}

#[test]
fn empty_single_and_large_duplicate_inputs_keep_the_same_contract() {
    for count in [0, 1, 8, 9, 64] {
        let source = "import 'only';\n".repeat(count);
        assert_eq!(
            collect_specifier_spans(&source, SourceType::ts()).len(),
            count
        );
        let expected = if count == 0 {
            Vec::new()
        } else {
            vec![(String::from("only"), Contextual)]
        };
        assert_eq!(
            collect_specifier_occurrences(&source, SourceType::ts()),
            expected
        );
    }
}
