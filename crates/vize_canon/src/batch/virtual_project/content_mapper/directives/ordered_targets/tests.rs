use std::ops::Range;

use super::{
    ContentMapperSpan, DiagnosticEcho, DirectiveTargets, mapped_ranges, partition_comparison_bound,
    try_ordered_ranges, worth_checking_order,
};
use crate::template_diagnostic_directives::{DirectivePolicy, TemplateDiagnosticDirectives};

#[derive(Clone)]
struct Directive {
    targets: Vec<Range<usize>>,
    expect: bool,
}

impl DirectiveTargets for Directive {
    fn targets(&self) -> &[Range<usize>] {
        &self.targets
    }

    fn expects_error(&self) -> bool {
        self.expect
    }
}

fn directives(count: usize) -> Vec<Directive> {
    (0..count)
        .map(|index| Directive {
            targets: std::iter::once(index * 4..index * 4 + 2).collect(),
            expect: index % 3 == 0,
        })
        .collect()
}

fn spans(count: usize) -> Vec<ContentMapperSpan> {
    (0..count)
        .map(|index| ContentMapperSpan([index * 10, 3, index * 4, 1, 0, 1]))
        .collect()
}

fn original(
    spans: &[ContentMapperSpan],
    directives: &[Directive],
    echoes: &[DiagnosticEcho],
) -> Vec<Vec<Range<usize>>> {
    directives
        .iter()
        .map(|directive| {
            super::super::mapped_virtual_ranges(
                spans,
                &directive.targets,
                if directive.expect { echoes } else { &[] },
            )
        })
        .collect()
}

#[test]
fn parsed_directives_use_the_shared_production_route_and_exact_original_policy() {
    let mut source = vize_l0::String::from("<template>\n");
    for index in 0..32 {
        let policy = match index % 3 {
            0 => "ignore",
            1 => "expect-error",
            _ => "skip",
        };
        source.push_str("<!-- @vue-");
        source.push_str(policy);
        source.push_str(" -->\n<div>{{ value }}</div>\n");
    }
    source.push_str("</template>\n");
    let authored = TemplateDiagnosticDirectives::for_sfc(&source);
    assert_eq!(authored.directives().len(), 32);
    let mut spans = Vec::new();
    let mut echoes = Vec::new();
    for (index, directive) in authored.directives().iter().enumerate() {
        let [target] = directive.targets.as_slice() else {
            panic!("flat authored fixture must retain one target");
        };
        for copy in 0..8 {
            let at = (index * 8 + copy) * 10;
            let original = target.start + 1;
            spans.push(ContentMapperSpan([at, 3, original, 1, 0, 1]));
            if copy % 2 == 0 {
                echoes.push(DiagnosticEcho {
                    generated: at..at + 3,
                    authored: original..original + 1,
                    suppress: true,
                });
            }
        }
    }
    let expected = authored
        .directives()
        .iter()
        .map(|directive| {
            super::super::mapped_virtual_ranges(
                &spans,
                &directive.targets,
                if directive.policy == DirectivePolicy::Expect {
                    &echoes
                } else {
                    &[]
                },
            )
        })
        .collect::<Vec<_>>();
    assert_eq!(
        try_ordered_ranges(&spans, authored.directives(), &echoes),
        Some(expected.clone()),
    );
    assert_eq!(
        mapped_ranges(&spans, authored.directives(), &echoes),
        expected
    );
}

#[test]
fn admission_keeps_few_directives_and_few_spans_on_the_original_work() {
    for (span_count, directive_count) in [(4096, 0), (4096, 1), (4096, 4), (1, 4096)] {
        let rows = spans(span_count);
        let directives = directives(directive_count);
        assert_eq!(try_ordered_ranges(&rows, &directives, &[]), None);
        assert_eq!(
            mapped_ranges(&rows, &directives, &[]),
            original(&rows, &directives, &[])
        );
    }
}

#[test]
fn non_power_of_two_admission_charges_the_actual_partition_bound() {
    for (span_count, directive_count) in [(128, 9), (4096, 17), (16, 33), (5, 129)] {
        assert!(!worth_checking_order(span_count, directive_count));
        let rows = spans(span_count);
        let directives = directives(directive_count);
        assert_eq!(try_ordered_ranges(&rows, &directives, &[]), None);
        assert_eq!(
            mapped_ranges(&rows, &directives, &[]),
            original(&rows, &directives, &[])
        );
    }
    for (span_count, directive_count) in [(17, 33), (6, 129)] {
        let rows = spans(span_count);
        let directives = directives(directive_count);
        assert_eq!(
            try_ordered_ranges(&rows, &directives, &[]),
            Some(original(&rows, &directives, &[]))
        );
    }
}

#[test]
fn partition_comparison_bound_covers_every_split_including_non_powers() {
    for count in 0..=513 {
        let values = (0..count).collect::<Vec<_>>();
        for split in 0..=count {
            let mut calls = 0;
            let position = values.partition_point(|value| {
                calls += 1;
                *value < split
            });
            assert_eq!(position, split);
            assert!(calls <= partition_comparison_bound(count));
        }
    }
}

#[test]
fn empty_source_and_target_points_keep_strict_touching_membership() {
    let touching = (0..128)
        .map(|index| Directive {
            targets: std::iter::once(index * 4..index * 4 + 4).collect(),
            expect: false,
        })
        .collect::<Vec<_>>();
    let points = (0..128)
        .map(|index| ContentMapperSpan([index * 10, 3, index * 4, 0, 0, 1]))
        .collect::<Vec<_>>();
    assert_eq!(
        try_ordered_ranges(&points, &touching, &[]),
        Some(vec![Vec::new(); 128])
    );
    let empty = (0..128)
        .map(|index| Directive {
            targets: std::iter::once(index * 4..index * 4).collect(),
            expect: false,
        })
        .collect::<Vec<_>>();
    assert_eq!(
        mapped_ranges(&points, &empty, &[]),
        vec![Vec::<Range<usize>>::new(); 128]
    );
    let crossed = (0..128)
        .map(|index: usize| {
            ContentMapperSpan([index * 10, 3, (index * 4).saturating_sub(1), 2, 0, 1])
        })
        .collect::<Vec<_>>();
    let expected = (0..128)
        .map(|index| {
            if index == 0 {
                Vec::new()
            } else {
                std::iter::once(index * 10..index * 10 + 3).collect()
            }
        })
        .collect::<Vec<_>>();
    assert_eq!(mapped_ranges(&crossed, &empty, &[]), expected);
    assert_eq!(
        mapped_ranges(&crossed, &empty, &[]),
        original(&crossed, &empty, &[])
    );
}

#[test]
fn expect_keeps_exact_adjacent_atom_identity_and_feature_rules() {
    let directives = (0..128)
        .map(|index| Directive {
            targets: std::iter::once(index * 100..index * 100 + 15).collect(),
            expect: true,
        })
        .collect::<Vec<_>>();
    let mut rows = Vec::new();
    let mut echoes = Vec::new();
    for index in 0..128 {
        let at = (index + 1) * 1000;
        let original = index * 100;
        rows.extend([
            ContentMapperSpan([at - 1, 1, original, 15, 1, 0]),
            ContentMapperSpan([at, 15, original, 15, 0, 1048575]),
            ContentMapperSpan([at + 15, 1, original, 15, 1, 0]),
        ]);
        echoes.push(DiagnosticEcho {
            generated: at..at + 15,
            authored: original..original + 15,
            suppress: true,
        });
    }
    assert_eq!(
        try_ordered_ranges(&rows, &directives, &echoes),
        Some(vec![Vec::new(); 128])
    );
    for echo in &mut echoes {
        echo.authored.start += 1;
        echo.authored.end += 1;
    }
    let wrappers = (0..128)
        .map(|index| {
            let at = (index + 1) * 1000;
            vec![at - 1..at, at + 15..at + 16]
        })
        .collect::<Vec<_>>();
    assert_eq!(mapped_ranges(&rows, &directives, &echoes), wrappers);
    assert_eq!(
        mapped_ranges(&rows, &directives, &echoes),
        original(&rows, &directives, &echoes)
    );
}

#[test]
fn overlapping_generated_ranges_union_online_without_retaining_raw_copies() {
    let rows = (0..128)
        .map(|index| ContentMapperSpan([index * 4, 8, 0, 10000, 0, 1]))
        .collect::<Vec<_>>();
    let directives = directives(128);
    assert_eq!(
        try_ordered_ranges(&rows, &directives, &[]),
        Some(vec![std::iter::once(0..516).collect::<Vec<_>>(); 128])
    );
    assert_eq!(
        mapped_ranges(&rows, &directives, &[]),
        original(&rows, &directives, &[])
    );
}

#[test]
fn unsupported_targets_and_generated_order_use_the_complete_original_fallback() {
    let rows = spans(128);
    let base = directives(128);
    for mode in 0..5 {
        let mut directives = base.clone();
        match mode {
            0 => directives[1].targets = std::iter::once(0..500).collect(),
            1 => directives.swap(126, 127),
            2 => directives.last_mut().unwrap().targets.push(0..500),
            3 => directives.last_mut().unwrap().targets.clear(),
            _ => {
                directives.last_mut().unwrap().targets = vec![Range {
                    start: 500,
                    end: 400,
                }]
            }
        }
        assert_eq!(try_ordered_ranges(&rows, &directives, &[]), None);
        assert_eq!(
            mapped_ranges(&rows, &directives, &[]),
            original(&rows, &directives, &[])
        );
    }
    let mut reversed = rows.clone();
    reversed.reverse();
    assert_eq!(try_ordered_ranges(&reversed, &base, &[]), None);
    assert_eq!(
        mapped_ranges(&reversed, &base, &[]),
        original(&reversed, &base, &[])
    );
    let mut late_disorder = rows.clone();
    late_disorder.last_mut().unwrap().0[0] = 0;
    assert_eq!(try_ordered_ranges(&late_disorder, &base, &[]), None);
    assert_eq!(
        mapped_ranges(&late_disorder, &base, &[]),
        original(&late_disorder, &base, &[])
    );
    let mut overflow = rows;
    *overflow.last_mut().unwrap() = ContentMapperSpan([1270, 3, usize::MAX - 1, 10, 0, 1]);
    assert_eq!(try_ordered_ranges(&overflow, &base, &[]), None);
    assert_eq!(
        mapped_ranges(&overflow, &base, &[]),
        original(&overflow, &base, &[])
    );
    let mut zero_length = overflow;
    *zero_length.last_mut().unwrap() = ContentMapperSpan([0, 0, usize::MAX - 1, 10, 0, 1]);
    assert_eq!(
        try_ordered_ranges(&zero_length, &base, &[]),
        Some(original(&zero_length, &base, &[]))
    );
}

#[test]
fn randomized_shared_mapping_matches_every_original_range_vector() {
    let mut seed = 0x12093_u64;
    for case in 0..512 {
        let mut next = || {
            seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1);
            (seed >> 32) as usize
        };
        let mut at = 0;
        let count = match case % 4 {
            0 => 9,
            1 => 17,
            2 => 33,
            _ => 129,
        };
        let directives = (0..count)
            .map(|_| {
                at += next() % 4;
                let length = next() % 4;
                let target = at..at + length;
                at += length;
                Directive {
                    targets: vec![target],
                    expect: next() % 2 == 0,
                }
            })
            .collect::<Vec<_>>();
        let rows = (0..128)
            .map(|index| {
                ContentMapperSpan([
                    index * 5,
                    next() % 12,
                    next() % 128,
                    next() % 20,
                    next() % 2,
                    next() % 2,
                ])
            })
            .collect::<Vec<_>>();
        let echoes = (0..32)
            .map(|index| DiagnosticEcho {
                generated: index * 20..index * 20 + 5,
                authored: index * 4..index * 4 + 4,
                suppress: true,
            })
            .collect::<Vec<_>>();
        assert_eq!(
            mapped_ranges(&rows, &directives, &echoes),
            original(&rows, &directives, &echoes),
            "case {case}"
        );
    }
}
