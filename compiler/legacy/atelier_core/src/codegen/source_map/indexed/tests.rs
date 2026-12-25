use super::{Work, resolve_indexed};
use crate::codegen::source_map::{SourceMapBuilder, resolve_positions};
use vize_shared_lib::String;

fn builder(rows: &[(usize, u32, Option<&str>)]) -> SourceMapBuilder {
    let mut builder = SourceMapBuilder::new();
    for &(generated, source, name) in rows {
        if let Some(name) = name {
            builder.add_named(generated, source, name);
        } else {
            builder.add_raw(generated, source);
        }
    }
    builder
}

#[test]
fn indexed_finish_keeps_complete_old_json_raw_named_ties_and_malformed_offset_semantics() {
    let rows = [
        (8, 2, Some("first")),
        (1, 8, None),
        (3, u32::MAX, Some("second")),
        (1, 0, Some("first")),
        (1, 0, None),
        (u32::MAX as usize, 4, None),
        (0, 1, Some("second")),
    ];
    for (generated, source) in [
        ("a😀é\r\nz", "日本😀\r\n終"),
        ("", ""),
        ("plain", "other\n"),
        ("\n\r\n", "\r\n\r"),
    ] {
        assert_eq!(
            builder(&rows).finish_indexed(generated, "same.vue", source),
            builder(&rows).finish(generated, "same.vue", source)
        );
    }
}

#[test]
fn dense_long_line_scans_each_text_once_even_with_reverse_source_queries() {
    for length in [64, 128, 256, 512, 1024, 4096] {
        let mut text = String::with_capacity(length);
        for _ in 0..length {
            text.push('x');
        }
        let rows: Vec<_> = (0..=length)
            .map(|offset| (offset, (length - offset) as u32, None))
            .collect();
        let builder = builder(&rows);
        let mut work = Work::default();
        let resolved = resolve_indexed(&text, &text, &builder.segments, &mut work);
        let actual: Vec<_> = resolved
            .into_iter()
            .map(|segment| {
                (
                    segment.generated_line,
                    segment.generated_column,
                    segment.source_line,
                    segment.source_column,
                    segment.name,
                )
            })
            .collect();
        let expected: Vec<_> = (0..=length)
            .map(|offset| (0, offset as u32, 0, (length - offset) as u32, None))
            .collect();
        assert_eq!(actual, expected);
        // These count bytes consumed by the actual production cursors, not a
        // timing threshold. Doubling segments cannot recount a line prefix.
        assert_eq!((work.generated_bytes, work.source_bytes), (length, length));
        assert_eq!(work.queries, 2 * (length + 1));
        assert_eq!(work.boundary_backsteps, 0);
    }
}

#[test]
fn unicode_crlf_clamping_and_nonmonotone_positions_match_old_resolution_with_bounded_work() {
    let mut text = String::default();
    for _ in 0..128 {
        text.push_str("日😀\r\né");
    }
    let rows: Vec<_> = (0..=text.len())
        .map(|offset| (offset, (text.len() - offset) as u32, None))
        .collect();
    let builder = builder(&rows);
    let mut work = Work::default();
    let indexed = resolve_indexed(&text, &text, &builder.segments, &mut work);
    let old = resolve_positions(&text, &text, &builder.segments);
    let positions = |segments: Vec<crate::codegen::source_map::ResolvedSegment>| {
        segments
            .into_iter()
            .map(|segment| {
                (
                    segment.generated_line,
                    segment.generated_column,
                    segment.source_line,
                    segment.source_column,
                    segment.name,
                )
            })
            .collect::<Vec<_>>()
    };
    assert_eq!(positions(indexed), positions(old));
    assert_eq!(
        (work.generated_bytes, work.source_bytes),
        (text.len(), text.len())
    );
    assert_eq!(work.queries, 2 * (text.len() + 1));
    assert!(work.boundary_backsteps <= 6 * (text.len() + 1));
}
