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
