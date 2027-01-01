use super::super::{
    VizeMapping, VizeSubSpan, map_generated_end_offset_to_source, map_generated_offset_to_source,
};

#[test]
fn declared_endpoints_preserve_whole_tokens_without_changing_start_affinity() {
    let mapping = VizeMapping {
        gen_range: 10..30,
        src_range: 100..140,
        sub_spans: vec![VizeSubSpan {
            gen_range: 12..18,
            src_range: 102..109,
        }],
    };
    assert_eq!(
        [10, 12, 14, 17, 18, 19, 29, 30, 31].map(|at| (
            map_generated_offset_to_source(&mapping, at),
            map_generated_end_offset_to_source(&mapping, at)
        )),
        [
            (100, 100),
            (102, 102),
            (104, 104),
            (107, 107),
            (108, 109),
            (109, 109),
            (119, 119),
            (120, 140),
            (121, 140)
        ],
    );
    let shorter = VizeMapping {
        gen_range: 0..20,
        src_range: 50..60,
        sub_spans: vec![VizeSubSpan {
            gen_range: 3..11,
            src_range: 52..57,
        }],
    };
    assert_eq!(
        [0, 3, 7, 10, 11, 12, 19, 20, 21].map(|at| (
            map_generated_offset_to_source(&shorter, at),
            map_generated_end_offset_to_source(&shorter, at)
        )),
        [
            (50, 50),
            (52, 52),
            (56, 56),
            (57, 57),
            (57, 57),
            (60, 60),
            (60, 60),
            (60, 60),
            (60, 60)
        ],
    );
}

#[test]
fn model_write_diagnostics_cover_the_authored_binding_without_widening_carets() {
    for binding in ["ro", "readonlyCounter", "値値"] {
        let end = 32 + binding.len();
        let mappings = [VizeMapping {
            gen_range: 0..100,
            src_range: 30..end + 5,
            sub_spans: vec![
                VizeSubSpan {
                    gen_range: 40..40 + binding.len(),
                    src_range: 32..end,
                },
                VizeSubSpan {
                    gen_range: 75..80, // synthetic .value property
                    src_range: 32..end,
                },
            ],
        }];
        let range = |start, stop| super::map_generated_range_to_source(&mappings, start, stop);
        assert_eq!(range(75, 80), Some((32, end)), "{binding}");
        assert_eq!(range(75, 76), Some((32, 33)));
        assert_eq!(range(79, 80), Some((end.min(36), end.min(36) + 1)));
        let caret = end.min(37);
        assert_eq!(range(80, 80), Some((caret, caret + 1)));
    }
}

#[test]
fn jsx_props_object_keeps_byte_offsets_on_the_enclosing_tag() {
    let mappings = [VizeMapping::new(40..42, 120..126)];
    assert_eq!(
        super::map_generated_range_to_source(&mappings, 40, 42),
        Some((120, 122))
    );
}

#[test]
fn a_single_camelized_token_retains_byte_offsets() {
    let mappings = [VizeMapping {
        gen_range: 0..100,
        src_range: 5..110,
        sub_spans: vec![VizeSubSpan {
            gen_range: 10..26,
            src_range: 19..36,
        }],
    }];
    assert_eq!(
        super::map_generated_range_to_source(&mappings, 10, 26),
        Some((19, 35))
    );
}

#[test]
fn contiguous_compressed_fragments_own_the_exact_shared_boundary() {
    let mapping = VizeMapping {
        gen_range: 10..24,
        src_range: 100..118,
        sub_spans: vec![
            VizeSubSpan {
                gen_range: 10..15,
                src_range: 100..105,
            },
            VizeSubSpan {
                gen_range: 15..16,
                src_range: 105..110,
            },
            VizeSubSpan {
                gen_range: 16..23,
                src_range: 110..117,
            },
            VizeSubSpan {
                gen_range: 23..24,
                src_range: 117..118,
            },
        ],
    };
    assert_eq!(map_generated_offset_to_source(&mapping, 16), 110);
    assert_eq!(map_generated_end_offset_to_source(&mapping, 16), 110);
    let mappings = [mapping];
    let range = |start, end| super::map_generated_range_to_source(&mappings, start, end);
    assert_eq!(range(16, 23), Some((110, 117)));
    assert_eq!(range(15, 16), Some((105, 110)));
    assert_eq!(range(16, 16), Some((110, 111)));
    assert_eq!(range(24, 24), Some((117, 118)));
}

#[test]
fn noncontiguous_or_overlapping_fragments_keep_existing_affinity() {
    for next in [
        VizeSubSpan {
            gen_range: 16..23,
            src_range: 120..127,
        },
        VizeSubSpan {
            gen_range: 15..23,
            src_range: 110..118,
        },
        VizeSubSpan {
            gen_range: 16..16,
            src_range: 110..110,
        },
    ] {
        let mapping = VizeMapping {
            gen_range: 10..24,
            src_range: 100..128,
            sub_spans: vec![
                VizeSubSpan {
                    gen_range: 15..16,
                    src_range: 105..110,
                },
                next,
            ],
        };
        assert_eq!(map_generated_offset_to_source(&mapping, 16), 106);
        assert_eq!(map_generated_end_offset_to_source(&mapping, 16), 110);
    }
}

#[test]
fn adjacent_multibyte_entity_fragments_retain_source_boundaries() {
    let mapping = VizeMapping {
        gen_range: 5..12,
        src_range: 20..31,
        sub_spans: vec![
            VizeSubSpan {
                gen_range: 5..8,
                src_range: 20..27,
            },
            VizeSubSpan {
                gen_range: 8..12,
                src_range: 27..31,
            },
        ],
    };
    assert_eq!(map_generated_offset_to_source(&mapping, 8), 27);
    assert_eq!(map_generated_end_offset_to_source(&mapping, 8), 27);
    assert_eq!(
        super::map_generated_range_to_source(&[mapping], 8, 12),
        Some((27, 31))
    );
}

#[test]
fn a_compressed_suffix_needs_a_contiguous_predecessor_and_both_row_ends() {
    let mut mapping = VizeMapping {
        gen_range: 10..14,
        src_range: 40..49,
        sub_spans: vec![
            VizeSubSpan {
                gen_range: 10..13,
                src_range: 40..43,
            },
            VizeSubSpan {
                gen_range: 13..14,
                src_range: 43..49,
            },
        ],
    };
    let range = |row: &VizeMapping, start| {
        super::map_generated_range_to_source(std::slice::from_ref(row), start, 14)
    };
    assert_eq!(range(&mapping, 11), Some((41, 49)));
    assert_eq!(range(&mapping, 14), Some((48, 49)));
    mapping.src_range.end += 1;
    assert_eq!(range(&mapping, 11), Some((41, 44)));
    mapping.src_range.end -= 1;
    mapping.gen_range.end += 1;
    assert_eq!(range(&mapping, 11), Some((41, 44)));
    mapping.gen_range.end -= 1;
    mapping.sub_spans[0].gen_range.end = 12;
    mapping.sub_spans[1].gen_range.start = 12;
    assert_eq!(range(&mapping, 13), Some((44, 45)));
    assert_eq!(range(&mapping, 12), Some((43, 49)));
    mapping.sub_spans[0].gen_range.end = 13;
    mapping.sub_spans[1].gen_range.start = 13;
    mapping.sub_spans[0].src_range.end -= 1;
    assert_eq!(range(&mapping, 11), Some((41, 44)));
}
